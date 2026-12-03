#!/usr/bin/env python3
"""
Era 24 (Colab side): pretrain the defect model on public road-damage data
(RDD2022, CC BY 4.0, Arya et al. 2024, figshare 10.6084/m9.figshare.21431547),
then fine-tune yolov8m-seg on our ~300 polygon-labelled frames.

Recipe (a): RDD2022 only has boxes, so we pretrain a yolov8m DETECTOR on it
with our 9 class ids (D00->long_crack, D10->trans_crack, D20->alligator_crack,
D40->pothole; every other RDD label is dropped), then build a 9-class
yolov8m-seg model, load COCO yolov8m-seg weights (gives the mask prototype
head), overwrite backbone/neck/box+class branches with the RDD detector, and
fine-tune on our raw polygons with the Era 22 recipe.

Runs as stages, each idempotent (skips work already done), so it can be run
under nohup and restarted after a disconnect:

  python yolo_rdd_pretrain.py download   # figshare zip -> /content/rdd (12.4 GB)
  python yolo_rdd_pretrain.py convert    # VOC xml -> YOLO detect, resized, 4 % val
  python yolo_rdd_pretrain.py pretrain --hours 2.5
  python yolo_rdd_pretrain.py finetune   # rdd init seeds 42/1 + COCO init seed 1
  python yolo_rdd_pretrain.py finetune --runs rddbb_s42,rddbb_s1   # RDD backbone only
  python yolo_rdd_pretrain.py evalpx     # quick held-out check (Colab side)

Our dataset is expected in /content/yolo_flat/{raw,flat} (the three pkg zips).
The official numbers come from ml/yolo_flat_retrain.py eval/evalpx on the Mac.
"""
import argparse
import glob
import json
import os
import random
import subprocess
import sys
import xml.etree.ElementTree as ET
import zipfile
from concurrent.futures import ProcessPoolExecutor

ROOT = "/content"
RDD_URL = "https://ndownloader.figshare.com/files/38030910"
RDD_ZIP = f"{ROOT}/rdd/RDD2022.zip"
RDD_RAW = f"{ROOT}/rdd/raw"
RDD_YOLO = f"{ROOT}/rdd/yolo"
OURS = f"{ROOT}/yolo_flat"
RUNS = f"{ROOT}/runs"
NAMES = ["long_crack", "trans_crack", "alligator_crack", "pothole", "patch",
         "degradation", "shadow", "manhole", "marking"]
RDD_MAP = {"D00": 0, "D10": 1, "D20": 2, "D40": 3}
# China_Drone is top-down aerial imagery: nothing like a Street View frame.
COUNTRIES = ["Czech", "Norway", "Japan", "India", "United_States", "China_MotorBike"]
MAX_SIDE = 1024          # Norway frames are 3650x2044; decode cost, not accuracy
W, H = 600, 400          # our frames


def sh(cmd):
    print("+", cmd, flush=True)
    subprocess.run(cmd, shell=True, check=True)


def download():
    os.makedirs(os.path.dirname(RDD_ZIP), exist_ok=True)
    if os.path.exists(RDD_ZIP) and os.path.getsize(RDD_ZIP) == 13264172619:
        print("zip already complete")
    else:
        # ndownloader redirects to a short-lived signed URL; -C - resumes with a fresh one.
        for _ in range(6):
            r = subprocess.run(f"curl -L --fail -C - --retry 5 -o {RDD_ZIP} {RDD_URL}", shell=True)
            if r.returncode in (0, 33) and os.path.getsize(RDD_ZIP) == 13264172619:
                break
    assert os.path.getsize(RDD_ZIP) == 13264172619, os.path.getsize(RDD_ZIP)
    os.makedirs(RDD_RAW, exist_ok=True)
    outer = zipfile.ZipFile(RDD_ZIP)
    print([i.filename for i in outer.infolist()][:20])
    for info in outer.infolist():
        name = os.path.basename(info.filename)
        country = name[:-4].replace("RDD2022_", "") if name.endswith(".zip") else None
        if country not in COUNTRIES or os.path.exists(f"{RDD_RAW}/{country}/.done"):
            continue
        outer.extract(info, f"{ROOT}/rdd/tmp")
        inner = f"{ROOT}/rdd/tmp/{info.filename}"
        zipfile.ZipFile(inner).extractall(f"{RDD_RAW}/{country}")
        os.remove(inner)
        open(f"{RDD_RAW}/{country}/.done", "w").close()
        print("extracted", country, flush=True)


def _convert_one(job):
    import cv2
    xml_path, img_path, out_img, out_lab = job
    root = ET.parse(xml_path).getroot()
    img = cv2.imread(img_path)
    if img is None:
        return "bad", 0
    h, w = img.shape[:2]
    lines = []
    for obj in root.iter("object"):
        cls = RDD_MAP.get((obj.findtext("name") or "").strip())
        bb = obj.find("bndbox")
        if cls is None or bb is None:
            continue
        x1, y1, x2, y2 = (float(bb.findtext(k)) for k in ("xmin", "ymin", "xmax", "ymax"))
        x1, x2 = max(0, min(x1, x2)), min(w, max(x1, x2))
        y1, y2 = max(0, min(y1, y2)), min(h, max(y1, y2))
        if x2 - x1 < 2 or y2 - y1 < 2:
            continue
        lines.append(f"{cls} {(x1 + x2) / 2 / w:.6f} {(y1 + y2) / 2 / h:.6f} {(x2 - x1) / w:.6f} {(y2 - y1) / h:.6f}")
    s = MAX_SIDE / max(h, w)
    if s < 1:
        img = cv2.resize(img, (round(w * s), round(h * s)), interpolation=cv2.INTER_AREA)
    cv2.imwrite(out_img, img, [cv2.IMWRITE_JPEG_QUALITY, 92])
    open(out_lab, "w").write("\n".join(lines) + ("\n" if lines else ""))
    return "ok", len(lines)


def convert():
    if os.path.exists(f"{RDD_YOLO}/data.yaml"):
        print("already converted")
        return
    jobs, stats = [], {}
    rng = random.Random(42)
    for c in COUNTRIES:
        xmls = sorted(glob.glob(f"{RDD_RAW}/{c}/**/train/annotations/xmls/*.xml", recursive=True))
        rng.shuffle(xmls)
        n_val = round(len(xmls) * 0.04)
        stats[c] = dict(train=len(xmls) - n_val, val=n_val)
        for i, x in enumerate(xmls):
            split = "val" if i < n_val else "train"
            stem = os.path.splitext(os.path.basename(x))[0]
            img = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(x))), "images", stem + ".jpg")
            if not os.path.exists(img):
                continue
            jobs.append((x, img, f"{RDD_YOLO}/images/{split}/{c}_{stem}.jpg",
                         f"{RDD_YOLO}/labels/{split}/{c}_{stem}.txt"))
    for d in ("images/train", "images/val", "labels/train", "labels/val"):
        os.makedirs(f"{RDD_YOLO}/{d}", exist_ok=True)
    n_box = n_bad = n_empty = 0
    with ProcessPoolExecutor(os.cpu_count()) as ex:
        for status, nb in ex.map(_convert_one, jobs, chunksize=64):
            n_bad += status == "bad"
            n_box += nb
            n_empty += status == "ok" and nb == 0
    stats["_total"] = dict(images=len(jobs) - n_bad, boxes=n_box, no_kept_box=n_empty, unreadable=n_bad)
    with open(f"{RDD_YOLO}/data.yaml", "w") as f:
        f.write(f"path: {RDD_YOLO}\ntrain: images/train\nval: images/val\nnames:\n"
                + "".join(f"  {i}: {n}\n" for i, n in enumerate(NAMES)))
    json.dump(stats, open(f"{RDD_YOLO}/stats.json", "w"), indent=1)
    print(json.dumps(stats, indent=1))


def pretrain(hours, batch):
    from ultralytics import YOLO
    last = f"{RUNS}/rdd_det/weights/last.pt"
    if os.path.exists(f"{RUNS}/rdd_det/done"):
        print("pretrain already done")
        return
    if os.path.exists(last):
        YOLO(last).train(resume=True)
    else:
        YOLO("yolov8m.pt").train(data=f"{RDD_YOLO}/data.yaml", epochs=40, time=hours, imgsz=640,
                                 batch=batch, workers=min(10, os.cpu_count()), seed=42, patience=100,
                                 close_mosaic=3, plots=False, project=RUNS, name="rdd_det",
                                 exist_ok=True, verbose=False)
    open(f"{RUNS}/rdd_det/done", "w").close()


def seg_from_rdd(rdd_weights, backbone_only=False):
    """9-class yolov8m-seg: COCO seg weights first (mask prototypes + coefficient
    branch), then every tensor of the RDD detector whose name and shape match
    (backbone_only: only layers 0-9, the CSP backbone + SPPF; neck/head stay COCO)."""
    from ultralytics import YOLO
    from ultralytics.nn.tasks import SegmentationModel
    seg = SegmentationModel("yolov8m-seg.yaml", nc=len(NAMES), verbose=False)
    coco = YOLO("yolov8m-seg.pt")
    seg.load(coco.model)
    rdd = YOLO(rdd_weights).model
    before = {k: v.clone() for k, v in seg.state_dict().items()}
    if backbone_only:
        sd = {k: v for k, v in rdd.float().state_dict().items() if int(k.split(".")[1]) <= 9}
        seg.load_state_dict(sd, strict=False)
    else:
        seg.load(rdd)
    changed = sum(not (before[k] == v).all() for k, v in seg.state_dict().items() if v.dtype.is_floating_point)
    print(f"RDD tensors loaded into seg model: {changed} changed", flush=True)
    coco.model = seg            # coco.ckpt stays set, so train() transfers seg's weights
    return coco


def finetune(runs):
    from ultralytics import YOLO
    rdd_best = f"{RUNS}/rdd_det/weights/best.pt"
    for name in runs:
        init, seed = name.split("_s")
        if os.path.exists(f"{RUNS}/{name}/weights/best.pt") and os.path.exists(f"{RUNS}/{name}/done"):
            continue
        model = (seg_from_rdd(rdd_best, backbone_only=init == "rddbb") if init.startswith("rdd")
                 else YOLO("yolov8m-seg.pt"))
        model.train(data=f"{OURS}/raw/data.yaml", epochs=80, patience=20, imgsz=640, batch=16,
                    device=0, seed=int(seed), workers=2, plots=False, project=RUNS, name=name,
                    exist_ok=True, verbose=False)
        open(f"{RUNS}/{name}/done", "w").close()


def evalpx(runs, confs=(0.3, 0.5)):
    """Same pixel metric as ml/yolo_flat_retrain.py evalpx, GT from the flat
    label files of the package (they are flatten() of the DB polygons)."""
    import cv2
    import numpy as np
    from ultralytics import YOLO
    prio = ["manhole", "marking", "shadow", "pothole", "alligator_crack", "trans_crack",
            "long_crack", "patch", "degradation"]
    damage = [NAMES.index(n) for n in ("long_crack", "trans_crack", "alligator_crack", "pothole", "patch", "degradation")]

    def raster(polys):
        lab = np.full((H, W), -1, np.int16)
        for name in reversed(prio):
            for n, pts in polys:
                if n == name:
                    m = np.zeros((H, W), np.uint8)
                    cv2.fillPoly(m, [np.round(pts).astype(np.int32)], 1)
                    lab[m > 0] = NAMES.index(name)
        return lab

    test_dir = f"{OURS}/flat/images/test"
    test = sorted(os.listdir(test_dir))
    gts = {}
    for f in test:
        polys = []
        for line in open(f"{OURS}/flat/labels/test/{os.path.splitext(f)[0]}.txt"):
            v = line.split()
            if len(v) >= 7:
                pts = np.asarray(v[1:], float).reshape(-1, 2) * [W, H]
                polys.append((NAMES[int(v[0])], pts))
        gts[f] = raster(polys)
    res = {}
    for name in runs:
        w = f"{RUNS}/{name}/weights/best.pt"
        if not os.path.exists(w):
            continue
        m = YOLO(w)
        r = m.val(data=f"{OURS}/raw/data.yaml", split="test", imgsz=640, conf=0.001, iou=0.6,
                  plots=False, verbose=False, project=f"{RUNS}/val", name=name, exist_ok=True)
        res[name] = dict(mask_map50_rawGT=round(float(r.seg.map50), 3))
        for conf in confs:
            tp = fp = fn = 0
            per = np.zeros((len(NAMES), 3))
            for f in test:
                g = gts[f]
                out = m(os.path.join(test_dir, f), conf=conf, imgsz=640, verbose=False)[0]
                polys = []
                if out.masks is not None:
                    for poly, c in zip(out.masks.xy, out.boxes.cls.cpu().numpy().astype(int)):
                        if len(poly) >= 3:
                            polys.append((NAMES[c], poly.astype(float)))
                p = raster(polys)
                gd, pd_ = np.isin(g, damage), np.isin(p, damage)
                tp += (gd & pd_).sum()
                fp += (~gd & pd_).sum()
                fn += (gd & ~pd_).sum()
                for k in range(len(NAMES)):
                    per[k] += [((g == k) & (p == k)).sum(), (p == k).sum(), (g == k).sum()]
            prec, rec = tp / max(tp + fp, 1), tp / max(tp + fn, 1)
            res[name][f"conf{conf}"] = dict(
                P=round(float(prec), 3), R=round(float(rec), 3),
                F1=round(float(2 * prec * rec / max(prec + rec, 1e-9)), 3),
                iou={NAMES[k]: round(float(per[k, 0] / max(per[k, 1] + per[k, 2] - per[k, 0], 1)), 3)
                     for k in range(len(NAMES)) if per[k, 2] > 0})
        print(name, json.dumps(res[name]), flush=True)
    json.dump(res, open(f"{RUNS}/evalpx_colab.json", "w"), indent=1)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("stage", choices=["download", "convert", "pretrain", "finetune", "evalpx"])
    ap.add_argument("--hours", type=float, default=2.5)
    ap.add_argument("--batch", type=int, default=32)
    ap.add_argument("--runs", default="rdd_s42,rdd_s1,coco_s1")
    a = ap.parse_args()
    runs = a.runs.split(",")
    {"download": download, "convert": convert, "pretrain": lambda: pretrain(a.hours, a.batch),
     "finetune": lambda: finetune(runs), "evalpx": lambda: evalpx(runs)}[a.stage]()
    sys.exit(0)
