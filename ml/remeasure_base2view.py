#!/usr/bin/env python3
"""
Era 23: re-measure the Era 8 "dinov2-base two-view" candidate
(recipe cls+patch+full_mid, dinov2-base, SVR) against the live champion's
recipe (cls+patch, dinov2-small, the champion artifact's own head) on today's
labels, paired on identical folds.

Reports (all spatial CV, nested cut-points, cell bootstrap):
  - official 1 km grid: metrics, paired Δ with 95% CI, per-class recall
  - Budapest only (same OOF predictions; paired Δ over Budapest cells)
  - frames labelled after the Era 8 selection (not in --era8-files): the
    recipe was chosen on the older frames, so this subset is fresh for it
  - K shifted grids (same offsets as Era 8: rng(seed 42).uniform): ΔQWK per shift
Writes OOF scores of both models to <cache>/oof_base2view.csv (for
ml/segment_eval-style checks) and a JSON summary.

Feature caches come from RQI_ML_CACHE (see ml/extract_candidate_base2view.py);
coordinates from RQI_ML_COORDS.

Usage:
  RQI_ML_CACHE=ml/cache/retrain/era23-base2view \
  RQI_ML_COORDS=ml/cache/retrain/<run>/image_coords.csv \
  .venv/bin/python ml/remeasure_base2view.py --shifts 6 [--era8-files npz/csv]
"""
import argparse
import json
import os
import sys
import time

import joblib
import numpy as np
import pandas as pd
from sklearn.base import clone
from sklearn.metrics import recall_score
from sklearn.svm import SVR

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import spatial_cv as S  # noqa: E402
from save_model_v2 import (CACHE, DROP_RQI5, ROAD_PROB_MIN,  # noqa: E402
                           build_features)

CAND_RECIPE, CAND_BACKBONE = "cls+patch+full_mid", "base"


def sub(res, m):
    return {k: (v[m] if isinstance(v, np.ndarray) and len(v) == len(m) else v)
            for k, v in res.items()}


def metrics(yc, res):
    m = S.ordinal_metrics(yc, res["pred"], res["oof"])
    rec = recall_score(yc, res["pred"], labels=S.RQI_LABELS, average=None,
                       zero_division=0)
    m.update({f"recall_{c}": float(r) for c, r in zip(S.RQI_LABELS, rec)})
    return m


def delta(yc, ref, new, groups):
    return {k: [round(x, 4) for x in v]
            for k, v in S.paired_bootstrap_delta(yc, ref, new, groups).items()}


def segments(length_m=200, n_boot=1000):
    """Paired segment-level check on the saved OOF scores (cheap version of
    ml/segment_eval.py): chains as there, 200 m pieces cut three ways, median
    OOF score per segment, cut-points for test fold k tuned on the OTHER folds'
    segments (their outer-OOF scores; no test label seen), length-weighted
    metrics, paired cell bootstrap."""
    import segment_eval as SE
    fr = pd.read_csv(os.path.join(CACHE, "oof_base2view.csv"))
    coords = S.load_coords(fr["image_filename"])
    fr["lat"], fr["lon"] = coords["lat"].values, coords["lon"].values
    fr["seq"], fr["coord_source"] = coords["seq"].values, coords["coord_source"].values
    fr["cell"] = S.grid_cells(fr["lat"].values, fr["lon"].values)
    fr["human_rqi"] = fr["rqi"]
    chain, _, fp, rank = SE.build_chains(fr)
    tabs = {"champion": [], "candidate": []}
    for ph in SE.PHASES:
        seg = SE.cut_segments(chain, fp, rank, length_m, ph)
        st = SE.segment_table(seg, fr, fp)
        for who in tabs:
            score = SE.aggregate(fr[f"oof_{who}"].values, seg, "median_score")
            tabs[who].append((st, score))
    out = {}
    rng = np.random.default_rng(S.SEED)
    cells = np.unique(fr["cell"])
    picks = [rng.choice(cells, size=len(cells), replace=True) for _ in range(n_boot)]
    boots = {}
    for who, parts in tabs.items():
        ths = SE.nested_cutpoints([(st["gt"].values, st["length"].values,
                                    st["fold"].values,
                                    [sc] * S.N_SPLITS) for st, sc in parts])
        gt = np.concatenate([st["gt"].values for st, _ in parts])
        w = np.concatenate([st["length"].values for st, _ in parts])
        cell = np.concatenate([st["cell"].values for st, _ in parts])
        area = np.concatenate([st["area"].values for st, _ in parts])
        sc = np.concatenate([s for _, s in parts])
        pred = np.concatenate([SE.apply_cutpoints(s, st["fold"].values, ths)
                               for st, s in parts])
        m = SE.wmetrics(gt, pred, sc, w)
        b = area == "budapest"
        mb = SE.wmetrics(gt[b], pred[b], sc[b], w[b])
        out[who] = {"qwk": m["qwk"], "mae": m["mae"], "bad_auc": m["bad_auc"],
                    "bp_qwk": mb["qwk"], "bp_mae": mb["mae"], "bp_auc": mb["bad_auc"]}
        boots[who] = SE.boot_matrix(cell, gt, pred, sc, w, picks)
    dlt = boots["candidate"] - boots["champion"]
    lo, hi = SE.ci(dlt)
    out["delta"] = {k: [out["candidate"][k] - out["champion"][k], float(lo[i]), float(hi[i])]
                    for i, k in enumerate(SE.KEYS) if k in ("qwk", "mae", "bad_auc")}
    print(f"[segments {length_m} m, median score, 3 phases, length-weighted]")
    for who in ("champion", "candidate"):
        o = out[who]
        print(f"  {who:9s} QWK {o['qwk']:.3f} MAE {o['mae']:.3f} AUC {o['bad_auc']:.3f}"
              f" | Budapest QWK {o['bp_qwk']:.3f} MAE {o['bp_mae']:.3f} AUC {o['bp_auc']:.3f}")
    print("  Δ " + "  ".join(f"{k} {v[0]:+.3f} [{v[1]:+.3f}, {v[2]:+.3f}]"
                             for k, v in out["delta"].items()))
    with open(os.path.join(CACHE, "remeasure_base2view_segments.json"), "w") as f:
        json.dump(out, f, indent=1)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--segments", action="store_true",
                    help="only the segment check on the saved OOF csv")
    ap.add_argument("--shifts", type=int, default=6)
    ap.add_argument("--era8-files", default=None,
                    help="npz with 'files' or csv with image_filename: the "
                         "frames Era 8 selected the recipe on")
    args = ap.parse_args()
    if args.segments:
        return segments()
    t0 = time.time()

    df = pd.read_csv(os.path.join(CACHE, "dataset_v2.csv"))
    keep = df["is_road_prob"].values >= ROAD_PROB_MIN
    if DROP_RQI5:
        keep &= ~np.isin(df["rqi"].values, S.DROPPED_LEVELS)
    d = df[keep].reset_index(drop=True)
    y = d["manual_rqi"].values.astype(float)
    yc = d["rqi"].values.astype(int)
    coords = S.load_coords(d["image_filename"])
    lat, lon, area = coords["lat"].values, coords["lon"].values, coords["area"].values
    groups = S.grid_cells(lat, lon)

    champ = joblib.load(os.path.join(CACHE, "rqi_model.joblib"))
    c_recipe = champ["feature_recipe"]["name"]
    c_head = champ["pipeline"].steps[-1][1]
    Xc = build_features(c_recipe, "small")[keep]
    Xn = build_features(CAND_RECIPE, CAND_BACKBONE)[keep]
    make_c = lambda: clone(c_head)  # noqa: E731
    make_n = lambda: SVR(C=1.0, gamma="scale", epsilon=0.05)  # noqa: E731
    print(f"n={len(d)} frames, {len(np.unique(groups))} cells; champion "
          f"{c_recipe}/small {Xc.shape[1]}d head {c_head}; candidate "
          f"{CAND_RECIPE}/{CAND_BACKBONE} {Xn.shape[1]}d", flush=True)

    rc = S.nested_spatial_cv(Xc, y, yc, groups, make_c)
    rn = S.nested_spatial_cv(Xn, y, yc, groups, make_n)
    out = {"n": int(len(d)), "cells": int(len(np.unique(groups))),
           "official": {"champion": metrics(yc, rc), "candidate": metrics(yc, rn),
                        "delta": delta(yc, rc, rn, groups)}}

    subsets = {"budapest": area == "budapest"}
    if args.era8_files:
        if args.era8_files.endswith(".npz"):
            old = set(np.load(args.era8_files, allow_pickle=True)["files"])
        else:
            old = set(pd.read_csv(args.era8_files)["image_filename"])
        subsets["new_since_era8"] = ~d["image_filename"].isin(old).values
        subsets["budapest_new_since_era8"] = subsets["new_since_era8"] & subsets["budapest"]
    for a in sorted(set(area)):
        if a != "budapest":
            subsets[a] = area == a
    for name, m in subsets.items():
        out[name] = {"n": int(m.sum()),
                     "champion": metrics(yc[m], sub(rc, m)),
                     "candidate": metrics(yc[m], sub(rn, m)),
                     "delta": delta(yc[m], sub(rc, m), sub(rn, m), groups[m])}

    for k in ("official", *subsets):
        o = out[k]
        c, n, dl = o["champion"], o["candidate"], o["delta"]
        print(f"\n[{k}] n={c['n']}")
        print(f"  champion  QWK {c['qwk']:.3f} MAE {c['mae']:.3f} AUC {c['bad_auc']:.3f} "
              f"recall " + " ".join(f"{c[f'recall_{i}']:.2f}" for i in S.RQI_LABELS))
        print(f"  candidate QWK {n['qwk']:.3f} MAE {n['mae']:.3f} AUC {n['bad_auc']:.3f} "
              f"recall " + " ".join(f"{n[f'recall_{i}']:.2f}" for i in S.RQI_LABELS))
        print("  Δ " + "  ".join(f"{m} {v[0]:+.3f} [{v[1]:+.3f}, {v[2]:+.3f}]"
                                 for m, v in dl.items()), flush=True)

    pd.DataFrame({"image_filename": d["image_filename"], "rqi": yc, "area": area,
                  "fold": rc["fold"], "oof_champion": rc["oof"],
                  "pred_champion": rc["pred"], "oof_candidate": rn["oof"],
                  "pred_candidate": rn["pred"]}).to_csv(
        os.path.join(CACHE, "oof_base2view.csv"), index=False)

    if args.shifts:
        rng = np.random.default_rng(S.SEED)
        offs = [tuple(rng.uniform(0, 1, 2)) for _ in range(args.shifts)]
        shifts = []
        for off in offs:
            g = S.grid_cells(lat, lon, offset=off)
            a = S.nested_spatial_cv(Xc, y, yc, g, make_c)
            b = S.nested_spatial_cv(Xn, y, yc, g, make_n)
            dl = delta(yc, a, b, g)
            shifts.append({"offset": [round(o, 3) for o in off], **dl})
            print(f"  shift {off[0]:.2f},{off[1]:.2f}: ΔQWK {dl['qwk'][0]:+.3f} "
                  f"[{dl['qwk'][1]:+.3f}, {dl['qwk'][2]:+.3f}]  ΔMAE {dl['mae'][0]:+.3f}"
                  f"  ΔAUC {dl['bad_auc'][0]:+.3f}", flush=True)
        dq = [s["qwk"][0] for s in shifts]
        out["shifts"] = {"grids": shifts, "mean_dqwk": float(np.mean(dq)),
                         "ci_above_0": int(sum(s["qwk"][1] > 0 for s in shifts))}
        print(f"  shifted grids: mean ΔQWK {np.mean(dq):+.3f}, CI>0 in "
              f"{out['shifts']['ci_above_0']}/{len(shifts)}")

    out["seconds"] = round(time.time() - t0)
    with open(os.path.join(CACHE, "remeasure_base2view.json"), "w") as f:
        json.dump(out, f, indent=1)
    print(f"\nsaved {CACHE}/remeasure_base2view.json ({out['seconds']} s)")


if __name__ == "__main__":
    main()
