#!/usr/bin/env python3
"""
Era 23: features for the Era 8 "dinov2-base two-view" RQI candidate
(recipe `cls+patch+full_mid`, backbone base) in ONE pass per frame.

The candidate needs, per frame:
  cls, patch            dinov2-base at 224 (HF processor: resize 256 + centre
                        crop 224), pooler output + mean patch token
                        -> same as feats_v2_base.npz (ml/extract_features_v2.py)
  full_midmean/midstd   dinov2-base on the whole frame at 588x392 (BICUBIC,
                        ImageNet norm), block-8 tokens of the road half
                        -> same as feats_hires_base_full.npz
                        (ml/extract_features_hires.py --backbone base --view full)

extract_features_v2.py would also run flip/crop views and CLIP (3x the work),
and the hires script loads the model separately; this script loads dinov2-base
once and writes both caches, aligned to a manifest, so the existing trainer and
gate (save_model_v2.build_features, evaluate_artifact.py) consume them through
RQI_ML_CACHE without touching the shared ml/cache.

It also runs on Colab (no repo-specific imports besides the two extractors'
constants): pass --images and --manifest there.

Usage:
  .venv/bin/python ml/extract_candidate_base2view.py --out-dir DIR [--limit 100]
      [--manifest ml/cache/dataset_v2.csv] [--images data/images] [--batch 16]
Outputs: DIR/feats_v2_base.npz (cls, patch, files) and
         DIR/feats_hires_base_full.npz (full_* pools, files, meta)
"""
import argparse
import json
import os
import sys
import time

import numpy as np
import pandas as pd
import torch
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from extract_features_hires import (MID_LAYER, VIEWS, pool,  # noqa: E402
                                    preprocess, region_masks)

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MODEL = "facebook/dinov2-base"
VIEW = "full"


def device():
    if torch.cuda.is_available():
        return "cuda"
    return "mps" if torch.backends.mps.is_available() else "cpu"


@torch.no_grad()
def run(paths, batch, dev):
    from transformers import AutoImageProcessor, AutoModel

    proc = AutoImageProcessor.from_pretrained(MODEL)
    model = AutoModel.from_pretrained(MODEL).to(dev).eval()
    box, size = VIEWS[VIEW]
    masks = region_masks(box, size)
    acc = {}
    t0 = time.time()
    for i in range(0, len(paths), batch):
        imgs = [Image.open(p).convert("RGB") for p in paths[i:i + batch]]
        # view 1: v2 recipe (224 centre crop)
        o = model(**proc(images=imgs, return_tensors="pt").to(dev))
        acc.setdefault("cls", []).append(o.pooler_output.float().cpu().numpy())
        acc.setdefault("patch", []).append(
            o.last_hidden_state[:, 1:].mean(1).float().cpu().numpy())
        # view 2: whole frame at 588x392, block-8 road-half pools
        x = torch.from_numpy(np.stack([preprocess(im, box, size) for im in imgs])).to(dev)
        o = model(pixel_values=x, output_hidden_states=True)
        tok = o.last_hidden_state[:, 1:]
        mid = o.hidden_states[MID_LAYER["base"]][:, 1:]
        feats = pool(tok, mid, masks, VIEW)
        feats["cls"] = o.pooler_output
        for k, v in feats.items():
            acc.setdefault(f"{VIEW}_{k}", []).append(v.float().cpu().numpy())
        done = i + len(imgs)
        print(f"   {done}/{len(paths)}  {done / (time.time() - t0):.2f} img/s",
              end="\r", flush=True)
    if dev == "mps":
        torch.mps.synchronize()
    elif dev == "cuda":
        torch.cuda.synchronize()
    print()
    return {k: np.concatenate(v) for k, v in acc.items()}, time.time() - t0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out-dir", required=True)
    ap.add_argument("--manifest", default=os.path.join(ROOT, "ml", "cache", "dataset_v2.csv"))
    ap.add_argument("--images", default=os.path.join(ROOT, "data", "images"))
    ap.add_argument("--batch", type=int, default=16)
    ap.add_argument("--limit", type=int, default=None)
    args = ap.parse_args()

    df = pd.read_csv(args.manifest)
    files = list(df["image_filename"])[:args.limit]
    paths = [os.path.join(args.images, f) for f in files]
    missing = [p for p in paths if not os.path.exists(p)]
    if missing:
        raise FileNotFoundError(f"{len(missing)} images missing, e.g. {missing[0]}")
    dev = device()
    print(f"{len(paths)} frames, device={dev}, {MODEL}, batch {args.batch}")
    feats, dt = run(paths, args.batch, dev)
    per = dt / len(paths)
    print(f"   {per * 1000:.0f} ms/frame (both views, incl. JPEG decode) -> "
          f"20k frames ≈ {20_000 * per / 60:.0f} min")
    os.makedirs(args.out_dir, exist_ok=True)
    tag = "" if args.limit is None else f".limit{args.limit}"
    files = np.array(files)
    np.savez_compressed(os.path.join(args.out_dir, f"feats_v2_base{tag}.npz"),
                        files=files, cls=feats.pop("cls"), patch=feats.pop("patch"))
    meta = {"backbone": MODEL, "view": VIEW, "box": VIEWS[VIEW][0],
            "size": VIEWS[VIEW][1], "mid_layer": MID_LAYER["base"],
            "sec_per_img": per, "device": dev}
    np.savez_compressed(os.path.join(args.out_dir, f"feats_hires_base_full{tag}.npz"),
                        files=files, meta=json.dumps(meta), **feats)
    print(f"   saved to {args.out_dir}")


if __name__ == "__main__":
    main()
