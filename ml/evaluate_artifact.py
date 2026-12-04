#!/usr/bin/env python3
"""
Promotion gate: measure ANY saved RQI artifact on the official SPATIAL CV
protocol and decide whether it may go live.

This is the contract referenced by AGENTS.md and ml/README.md: a new/changed
`ml/cache/rqi_model.joblib` may only ship if it MEETS OR BEATS the current
champion on the same spatially grouped 5-fold split (1 km grid cells,
StratifiedGroupKFold, seed=42) as ml/experiments.py — see ml/spatial_cv.py.

Why spatial: Street View frames are ~10 m apart. The old random 5-fold put
near-identical neighbours of a test frame into the training set and reported
QWK 0.895; on streets the model has never seen the same champion scores ~0.77.
The gate now measures the latter, honest number.

What it does (no leakage):
  1. Load the artifact; read its feature_recipe + backbone; clone the trained
     head (last pipeline step) so we evaluate the SAME recipe/hyperparameters.
  2. Rebuild features from the cache and run spatial 5-fold CV, refitting the
     head on each train fold (the artifact's own fit is ignored).
  3. Ordinal cut-points are tuned per outer fold on INNER spatial OOF
     predictions (the artifact's stored thresholds are NOT used — they were
     tuned on all labels, so using them here would leak).
  4. Report MAE / exact / ±1 / QWK / bad-road acc+AUC, fold spread and a
     per-area breakdown.
  5. Gate = PAIRED comparison on the SAME data and folds (2026-12-03). The
     reference is the live champion's recipe, trained only on the champion's
     own training frames (--reference-labels: a CSV with image_filename) or,
     without that file, on all frames (a pure recipe comparison). The candidate
     passes when it is not measurably worse (non-inferiority on the cell-
     bootstrap CI of each delta) and clears a loose absolute floor that only
     catches a broken pipeline.

     Why paired: the old gate compared against fixed numbers (QWK 0.774 ...)
     measured on the 2026-11-18 label set. New labels are often the hardest
     cases (e.g. Budapest boulevards the model gets wrong), so the same model
     scores lower on the bigger set although it got better. Comparing both
     models on identical test frames removes that effect.

Exit code 0 = PASS (promotable), 1 = FAIL, 2 = error (missing cache etc.).

Usage:
  .venv/bin/python ml/evaluate_artifact.py                      # default artifact
  .venv/bin/python ml/evaluate_artifact.py path/to/other.joblib \
      [--reference-labels path/to/champion_dataset_v2.csv]
"""
import os
import sys

import joblib
import numpy as np
import pandas as pd
from sklearn.base import clone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import spatial_cv as S  # noqa: E402
# Reuse the exact recipe/feature logic the trainer uses.
from save_model_v2 import (DROP_RQI5, ROAD_PROB_MIN,  # noqa: E402
                           build_features)

ROOT = S.ROOT
# RQI_ML_CACHE: see save_model_v2.py. The champion is <cache>/rqi_model.joblib
# (ml/retrain.py links it there).
CACHE = os.environ.get("RQI_ML_CACHE") or os.path.join(ROOT, "ml", "cache")
DEFAULT_ARTIFACT = os.path.join(CACHE, "rqi_model.joblib")

# Paired non-inferiority margins on the candidate − reference delta (95%
# cell-bootstrap CI bound). The worst plausible loss must stay inside these.
MARGIN = {"qwk": -0.02, "mae": 0.02, "bad_auc": -0.01}
# Absolute floor: far below the champion (QWK 0.774 / MAE 0.405 / AUC 0.934 on
# the 2026-11-18 labels); it only catches a broken pipeline or scale mix-up.
FLOOR = {"qwk": 0.70, "mae": 0.50, "bad_auc": 0.88}


def decide(metrics, delta):
    """Gate checks. metrics: candidate spatial-CV metrics. delta: paired
    {metric: (d, lo, hi)} candidate − reference, or None (no reference).
    Returns {check name: bool}; the gate passes when all are True."""
    checks = {
        "floor qwk": metrics["qwk"] >= FLOOR["qwk"],
        "floor mae": metrics["mae"] <= FLOOR["mae"],
        "floor bad_auc": metrics["bad_auc"] >= FLOOR["bad_auc"],
    }
    if delta is not None:
        checks["paired qwk"] = delta["qwk"][1] >= MARGIN["qwk"]
        checks["paired mae"] = delta["mae"][2] <= MARGIN["mae"]
        checks["paired bad_auc"] = delta["bad_auc"][1] >= MARGIN["bad_auc"]
    return checks


def _backbone_key(name: str) -> str:
    # full HF backbone name -> feats_v2_<key>.npz cache key.
    return {
        "facebook/dinov2-small": "small",
        "facebook/dinov2-base": "base",
        "facebook/dinov3-vits16-pretrain-lvd1689m": "v3small",
        "facebook/dinov3-vitb16-pretrain-lvd1689m": "v3base",
    }.get(name, "small")


def _head_from_artifact(pipe):
    """Clone the head (final estimator) so we refit the same hyperparameters."""
    est = pipe.steps[-1][1] if hasattr(pipe, "steps") else pipe
    return clone(est)


def main(argv):
    import argparse
    ap = argparse.ArgumentParser(description="RQI promotion gate (paired spatial CV)")
    ap.add_argument("artifact", nargs="?", default=DEFAULT_ARTIFACT)
    ap.add_argument("--reference-labels", default=None,
                    help="CSV with image_filename: the champion's training frames")
    args = ap.parse_args(argv[1:])
    path, ref_labels = args.artifact, args.reference_labels
    if ref_labels is not None and not os.path.exists(ref_labels):
        print(f"ERROR: reference labels not found: {ref_labels}")
        return 2
    if not os.path.exists(path):
        print(f"ERROR: artifact not found: {path}")
        return 2

    art = joblib.load(path)
    recipe = art.get("feature_recipe", {}).get("name")
    if recipe is None:
        print("ERROR: artifact has no feature_recipe (v1 artifact?); cannot gate.")
        return 2
    backbone = _backbone_key(art.get("backbone", "facebook/dinov2-small"))
    head = _head_from_artifact(art["pipeline"])

    print(f"Artifact : {os.path.relpath(path, ROOT)}")
    print(f"Recipe   : {recipe}  |  backbone: {backbone}  |  head: "
          f"{type(head).__name__}")
    print(f"CV       : spatial {S.N_SPLITS}-fold StratifiedGroupKFold, "
          f"{S.CELL_M} m grid cells, seed={S.SEED}; cut-points nested "
          f"(inner {S.INNER_SPLITS}-fold spatial)\n")

    try:
        X_all = build_features(recipe, backbone)
    except FileNotFoundError as e:
        print(f"ERROR: feature cache missing ({e}). Run extract_features_v2.py.")
        return 2

    df = pd.read_csv(os.path.join(CACHE, "dataset_v2.csv"))
    keep = df["is_road_prob"].values >= ROAD_PROB_MIN
    if DROP_RQI5:
        keep &= ~np.isin(df["rqi"].values, S.DROPPED_LEVELS)
    X, df = X_all[keep], df[keep].reset_index(drop=True)
    y = df["manual_rqi"].values.astype(float)
    yc = df["rqi"].values.astype(int)
    try:
        coords = S.load_coords(df["image_filename"])
    except (KeyError, ValueError, FileNotFoundError) as e:
        print(f"ERROR: {e}")
        return 2
    groups = S.grid_cells(coords["lat"].values, coords["lon"].values)

    res = S.nested_spatial_cv(X, y, yc, groups, lambda: clone(head))
    metrics = S.ordinal_metrics(yc, res["pred"], res["oof"])
    spread = S.per_fold_std(yc, res)
    ci = S.cluster_bootstrap_ci(yc, res, groups)

    print(f"n={len(df)} images in {len(np.unique(groups))} cells")
    print(f"  MAE      : {metrics['mae']:.3f}   (fold std {spread['mae']:.3f})")
    print(f"  exact    : {metrics['exact']:.3f}")
    print(f"  ±1 acc   : {metrics['off1']:.3f}")
    print(f"  QWK      : {metrics['qwk']:.3f}   (fold std {spread['qwk']:.3f})")
    print(f"  bad acc  : {metrics['bad_acc']:.3f}")
    print(f"  bad AUC  : {metrics['bad_auc']:.3f}   (fold std {spread['bad_auc']:.3f})")
    print("  95% CI (cell bootstrap): " + "  ".join(
        f"{k} [{a:.3f}, {b:.3f}]" for k, (a, b) in ci.items()) + "\n")

    print("  per area (same OOF predictions; informational, not gated):")
    area = coords["area"].values
    for a, label in S.AREA_LABELS.items():
        s = area == a
        if not s.any():
            continue
        m = S.ordinal_metrics(yc[s], res["pred"][s], res["oof"][s])
        print(f"    {label:22s} n={m['n']:>4}  QWK={m['qwk']:.3f}  "
              f"MAE={m['mae']:.3f}  exact={m['exact']:.3f}  AUC={m['bad_auc']:.3f}")
    print()

    # Reference: the champion recipe on the same folds of the same data.
    delta = None
    same = os.path.abspath(path) == os.path.abspath(DEFAULT_ARTIFACT)
    if ref_labels is None and same:
        print("  (no reference: this IS the champion and no --reference-labels; floor only)")
    elif not os.path.exists(DEFAULT_ARTIFACT):
        print(f"ERROR: champion not found for the paired gate: {DEFAULT_ARTIFACT}")
        return 2
    else:
        champ = joblib.load(DEFAULT_ARTIFACT)
        cX = build_features(champ["feature_recipe"]["name"],
                            _backbone_key(champ.get("backbone", "")))[keep]
        chead = _head_from_artifact(champ["pipeline"])
        if ref_labels is not None:
            ref_files = set(pd.read_csv(ref_labels)["image_filename"])
            mask = df["image_filename"].isin(ref_files).values
            what = f"champion recipe on its own {int(mask.sum())} training frames"
        else:
            mask = np.ones(len(df), bool)
            what = "champion recipe on all frames (recipe comparison)"
        cres = S.masked_nested_cv(cX, y, yc, groups, lambda: clone(chead), mask)
        delta = S.paired_bootstrap_delta(yc, cres, res, groups)
        print(f"  paired vs reference ({what}); candidate − reference, same folds:")
        for k, (dv, a, b) in delta.items():
            print(f"    Δ{k:8s} {dv:+.3f}  95% CI [{a:+.3f}, {b:+.3f}]")
        print()

    checks = decide(metrics, delta)
    for k, ok in checks.items():
        kind, m = k.split(" ")
        if kind == "floor":
            arrow = "≤" if m == "mae" else "≥"
            print(f"  [{'PASS' if ok else 'FAIL'}] {m} {metrics[m]:.3f} {arrow} floor {FLOOR[m]}")
        else:
            bound = delta[m][2] if m == "mae" else delta[m][1]
            arrow = "≤" if m == "mae" else "≥"
            side = "CI high" if m == "mae" else "CI low"
            print(f"  [{'PASS' if ok else 'FAIL'}] Δ{m} {side} {bound:+.3f} {arrow} {MARGIN[m]:+.2f}")

    passed = all(checks.values())
    print(f"\n{'✅ PASS — promotable' if passed else '❌ FAIL — do NOT ship'}")
    if delta is not None:
        better = (delta["qwk"][1] > 0 and delta["mae"][2] < 0.02
                  and delta["bad_auc"][1] > -0.01)
        print("  → measurably better (ΔQWK CI > 0): "
              f"{'YES' if better else 'NO (not worse is enough to pass)'}")
    return 0 if passed else 1


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
