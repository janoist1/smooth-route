#!/usr/bin/env python3
"""
T-132 follow-up: do non-overlapping ("flattened") defect labels train a better
YOLO model than the owner's overlapping polygons?

The owner's polygons (training_data.annotations) overlap on ~42 % of frames:
"degradation" is drawn around potholes, patches and crack networks, markings over
cracks. This script rasterises each frame's polygons and gives every pixel ONE
class by the same priority the app uses since T-132 (backend/app/services/
mask_resolve.py): manhole > marking > shadow > pothole > alligator_crack >
trans_crack > long_crack > patch > degradation; "ignore"/vehicle areas drop out.
Each class's connected regions become YOLO-seg polygons again.

Split (as Era 14): frames whose annotations were last edited AFTER the production
checkpoint was trained are the held-out test set (the production model never saw
them). The rest is the training pool (85 % train / 15 % val, seeded).

Steps:
  prepare  -> <out>/{raw,flat}/{images,labels}/{train,val,test} + data.yaml
  train    -> trains the same recipe on raw and on flat labels
  eval     -> production model, raw-trained, flat-trained on the held-out frames,
              against flat GT (one class per pixel) and raw GT

Usage:
  /Users/i/Dev/smooth-route/.venv/bin/python ml/yolo_flat_retrain.py prepare --out DIR
  ... train --out DIR [--model yolov8s-seg.pt --epochs 80]
  ... eval --out DIR
"""
import argparse
import datetime as dt
import json
import os
import random
import sys

import cv2
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from yolo_eval import NAMES, WEIGHTS, H, W, db_rows  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PRIORITY = ["manhole", "marking", "shadow", "pothole", "alligator_crack", "trans_crack",
            "long_crack", "patch", "degradation"]
EXCLUDE = {"ignore", "vehicle"}
MIN_AREA = 20


def raw_lines(ann):
    out = []
    for p in ann:
        if p.get("label") not in NAMES or len(p.get("points", [])) < 3:
            continue
        pts = np.asarray(p["points"], float)
        out.append((p["label"], pts))
    return out


def flatten(ann):
    """Polygons -> one class per pixel by PRIORITY -> polygons."""
    masks = {}
    excluded = np.zeros((H, W), np.uint8)
    for p in ann:
        pts = p.get("points") or []
        if len(pts) < 3:
            continue
        poly = np.round(np.asarray(pts, float)).astype(np.int32)
        if p.get("label") in EXCLUDE:
            cv2.fillPoly(excluded, [poly], 1)
        elif p.get("label") in NAMES:
            cv2.fillPoly(masks.setdefault(p["label"], np.zeros((H, W), np.uint8)), [poly], 1)
    claimed = excluded.astype(bool)
    out = []
    for name in PRIORITY:
        if name not in masks:
            continue
        visible = masks[name].astype(bool) & ~claimed
        claimed |= masks[name].astype(bool)
        out += [(name, pts) for pts in _hole_free_polygons(visible.astype(np.uint8))]
    return out


def _hole_free_polygons(mask, ox=0, oy=0, depth=0):
    """YOLO-seg polygons cannot have holes: a region around a higher-priority
    defect (a ring) is split in halves until each piece fills only its own pixels."""
    cnts, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    for c in cnts:
        if cv2.contourArea(c) <= MIN_AREA:
            continue
        x, y, w, h = cv2.boundingRect(c)
        local = mask[y:y + h, x:x + w]
        approx = cv2.approxPolyDP(c, 0.003 * cv2.arcLength(c, True), True)
        filled = np.zeros_like(local)
        cv2.fillPoly(filled, [approx - np.array([x, y])], 1)
        if (filled > local).sum() <= MIN_AREA or depth >= 6 or min(w, h) < 4:
            if len(approx) >= 3:
                yield (approx.reshape(-1, 2) + [ox, oy]).astype(float)
            continue
        own = np.zeros_like(local)
        cv2.fillPoly(own, [c - np.array([x, y])], 1)
        part = (local & own).astype(np.uint8)
        if w >= h:
            halves = ((part[:, :w // 2], 0, 0), (part[:, w // 2:], w // 2, 0))
        else:
            halves = ((part[:h // 2], 0, 0), (part[h // 2:], 0, h // 2))
        for sub, dx, dy in halves:
            yield from _hole_free_polygons(np.ascontiguousarray(sub), ox + x + dx, oy + y + dy, depth + 1)


def write(base, split, fname, polys):
    img_dir, lab_dir = (os.path.join(base, d, split) for d in ("images", "labels"))
    os.makedirs(img_dir, exist_ok=True)
    os.makedirs(lab_dir, exist_ok=True)
    dst = os.path.join(img_dir, fname)
    if not os.path.lexists(dst):
        os.symlink(os.path.join(ROOT, "data", "images", fname), dst)
    with open(os.path.join(lab_dir, os.path.splitext(fname)[0] + ".txt"), "w") as f:
        for name, pts in polys:
            pts = pts.copy()
            pts[:, 0] = np.clip(pts[:, 0] / W, 0, 1)
            pts[:, 1] = np.clip(pts[:, 1] / H, 0, 1)
            f.write(f"{NAMES.index(name)} " + " ".join(f"{v:.5f}" for v in pts.ravel()) + "\n")


def overlap_share(polys):
    if len(polys) < 2:
        return False
    ms = []
    for _, pts in polys:
        m = np.zeros((H, W), np.uint8)
        cv2.fillPoly(m, [np.round(pts).astype(np.int32)], 1)
        ms.append(m.astype(bool))
    return any((ms[i] & ms[j]).sum() > 30 for i in range(len(ms)) for j in range(i + 1, len(ms)))


def prepare(out):
    import torch
    trained = dt.datetime.fromisoformat(torch.load(WEIGHTS, map_location="cpu", weights_only=False)["date"])
    rows = [r for r in db_rows() if os.path.exists(os.path.join(ROOT, "data", "images", r[0]))]
    test = [r for r in rows if r[2] > trained]
    pool = [r for r in rows if r[2] <= trained]
    random.Random(42).shuffle(pool)
    n_val = round(len(pool) * 0.15)
    splits = {"test": test, "val": pool[:n_val], "train": pool[n_val:]}
    stats = {}
    for split, rs in splits.items():
        ov_raw = ov_flat = n_raw = n_flat = 0
        for fname, ann, _ in rs:
            r, fl = raw_lines(ann), flatten(ann)
            write(os.path.join(out, "raw"), split, fname, r)
            write(os.path.join(out, "flat"), split, fname, fl)
            n_raw += len(r)
            n_flat += len(fl)
            ov_raw += overlap_share(r)
            ov_flat += overlap_share(fl)
        stats[split] = dict(frames=len(rs), raw_polygons=n_raw, flat_polygons=n_flat,
                            raw_frames_with_overlap=ov_raw, flat_frames_with_overlap=ov_flat)
    for kind in ("raw", "flat"):
        with open(os.path.join(out, kind, "data.yaml"), "w") as f:
            f.write(f"path: {os.path.join(out, kind)}\ntrain: images/train\nval: images/val\ntest: images/test\n"
                    "names:\n" + "".join(f"  {i}: {nm}\n" for i, nm in enumerate(NAMES)))
    json.dump(stats, open(os.path.join(out, "prepare.json"), "w"), indent=1)
    print(json.dumps(stats, indent=1))


def train(out, model, epochs):
    from ultralytics import YOLO
    for kind in ("flat", "raw"):
        YOLO(os.path.join(ROOT, "data", "models", model)).train(
            data=os.path.join(out, kind, "data.yaml"), epochs=epochs, patience=20, imgsz=640,
            batch=8, device="mps", seed=42, deterministic=False, workers=2, plots=False,
            project=os.path.join(out, "runs"), name=kind, exist_ok=True, verbose=False)


def _extra(extra):
    """--extra "name=path,name2=path2": more checkpoints to score (Era 24)."""
    return dict(kv.split("=", 1) for kv in extra.split(",")) if extra else {}


def evaluate(out, extra=None, tag=""):
    from ultralytics import YOLO
    models = {"production (Colab 2026-01-05)": WEIGHTS,
              "retrained on raw labels": os.path.join(out, "runs/raw/weights/best.pt"),
              "retrained on flat labels": os.path.join(out, "runs/flat/weights/best.pt"), **_extra(extra)}
    res = {}
    for gt in ("flat", "raw"):
        for name, w in models.items():
            if not os.path.exists(w):
                continue
            r = YOLO(w).val(data=os.path.join(out, gt, "data.yaml"), split="test", imgsz=640, device="mps",
                            conf=0.001, iou=0.6, plots=False, verbose=False,
                            project=os.path.join(out, "val"), name=f"{gt}-{len(res)}", exist_ok=True)
            res[f"{name} | GT {gt}"] = dict(mask_map50=round(float(r.seg.map50), 3), mask_p=round(float(r.seg.mp), 3),
                                            mask_r=round(float(r.seg.mr), 3), box_map50=round(float(r.box.map50), 3))
            print(f"{name:32s} GT {gt:4s} mask mAP50 {r.seg.map50:.3f}  P {r.seg.mp:.2f}  R {r.seg.mr:.2f}  box mAP50 {r.box.map50:.3f}")
    json.dump(res, open(os.path.join(out, f"eval{tag}.json"), "w"), indent=1)


def raster(polys):
    """One class id per pixel (-1 = none) from polygons, in PRIORITY order."""
    lab = np.full((H, W), -1, np.int16)
    for name in reversed(PRIORITY):
        for n, pts in polys:
            if n == name:
                m = np.zeros((H, W), np.uint8)
                cv2.fillPoly(m, [np.round(pts).astype(np.int32)], 1)
                lab[m > 0] = NAMES.index(name)
    return lab


def predict_raster(model, path, conf):
    r = model(path, conf=conf, imgsz=640, verbose=False, device="mps")[0]
    polys = []
    if r.masks is not None:
        for poly, c in zip(r.masks.xy, r.boxes.cls.cpu().numpy().astype(int)):
            if len(poly) >= 3:
                polys.append((NAMES[c], poly.astype(float)))
    return raster(polys)


def evaluate_pixels(out, conf=0.3, extra=None, tag=""):
    """Pixel-level agreement with the flat GT on the held-out frames: what the
    overlay and damage % actually use. Instance mAP penalises the split rings."""
    from ultralytics import YOLO
    damage = [NAMES.index(n) for n in ("long_crack", "trans_crack", "alligator_crack", "pothole", "patch", "degradation")]
    rows = {r[0]: r[1] for r in db_rows()}
    test = sorted(os.listdir(os.path.join(out, "flat/images/test")))
    gts = {f: raster(flatten(rows[f])) for f in test}
    models = {"production": WEIGHTS, "raw-retrained": os.path.join(out, "runs/raw/weights/best.pt"),
              "flat-retrained": os.path.join(out, "runs/flat/weights/best.pt"), **_extra(extra)}
    res = {}
    for name, w in models.items():
        if not os.path.exists(w):
            continue
        m = YOLO(w)
        tp = fp = fn = 0
        per = np.zeros((len(NAMES), 3))          # inter, pred, gt per class
        for f in test:
            g = gts[f]
            p = predict_raster(m, os.path.join(out, "flat/images/test", f), conf)
            gd, pd_ = np.isin(g, damage), np.isin(p, damage)
            tp += (gd & pd_).sum()
            fp += (~gd & pd_).sum()
            fn += (gd & ~pd_).sum()
            for k in range(len(NAMES)):
                per[k] += [((g == k) & (p == k)).sum(), (p == k).sum(), (g == k).sum()]
        prec, rec = tp / max(tp + fp, 1), tp / max(tp + fn, 1)
        ious = {NAMES[k]: round(float(per[k, 0] / max(per[k, 1] + per[k, 2] - per[k, 0], 1)), 3)
                for k in range(len(NAMES)) if per[k, 2] > 0}
        res[name] = dict(damage_precision=round(float(prec), 3), damage_recall=round(float(rec), 3),
                         damage_f1=round(float(2 * prec * rec / max(prec + rec, 1e-9)), 3), class_iou=ious)
        print(f"{name:16s} damage pixels: precision {prec:.2f} recall {rec:.2f} F1 {res[name]['damage_f1']:.2f} | IoU {ious}")
    json.dump(res, open(os.path.join(out, f"eval_pixels_conf{conf}{tag}.json"), "w"), indent=1)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("step", choices=["prepare", "train", "eval", "evalpx"])
    ap.add_argument("--out", required=True)
    ap.add_argument("--model", default="yolov8s-seg.pt")
    ap.add_argument("--epochs", type=int, default=80)
    ap.add_argument("--conf", type=float, default=0.3, help="evalpx confidence threshold")
    ap.add_argument("--extra", default="", help='more checkpoints: "name=path,name2=path2"')
    ap.add_argument("--tag", default="", help="suffix for the output json (keeps earlier results)")
    a = ap.parse_args()
    {"prepare": lambda: prepare(a.out), "train": lambda: train(a.out, a.model, a.epochs),
     "eval": lambda: evaluate(a.out, a.extra, a.tag),
     "evalpx": lambda: evaluate_pixels(a.out, a.conf, a.extra, a.tag)}[a.step]()
