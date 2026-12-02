"""Vehicle occlusion of the road surface per frame (T-113).

Oncoming or leading vehicles can hide most of the road in a frame. This script
measures how much, with the COCO detector already on disk, and checks whether
it biases the RQI score before anything is filtered.

    .venv/bin/python ml/occlusion.py detect     # YOLO over every scored frame (resumable)
    .venv/bin/python ml/occlusion.py report     # bias check + contact sheet of the worst frames

Occlusion = the share of the ROAD REGION covered by vehicle boxes (car, motorcycle,
bus, truck; conf >= 0.35). The road region is the lower half of the 600x400
frame, 10-90 % of its width: with pitch -20 deg that is the surface the model
judges. Boxes are rasterised on a 60x40 grid, so overlapping vehicles count once.

Output: ml/cache/occlusion.csv (id, occ_road = traffic cover, own_car = cover by the
camera car's own roof/bonnet, n_vehicles).

`report` compares each frame's score with the median of its neighbours (other
usable frames within 40 m, camera bearing within 45 deg mod 180) per occlusion
bucket. A filter is only worth it if occluded frames deviate more than clear ones.
"""
from __future__ import annotations

import argparse
import math
import os
import sys
from collections import defaultdict

import numpy as np
import pandas as pd

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
IMAGE_DIR = os.path.join(ROOT, "data", "images")
MODEL = os.path.join(ROOT, "data", "models", "yolo12s.pt")
OUT_CSV = os.path.join(ROOT, "ml", "cache", "occlusion.csv")
SHEET = os.path.join(ROOT, "ml", "cache", "occlusion_sheet.jpg")

VEHICLES = (2, 3, 5, 7)          # COCO: car, motorcycle, bus, truck
CONF = 0.35
GRID_W, GRID_H = 60, 40
ROI_Y0, ROI_X0, ROI_X1 = 0.5, 0.1, 0.9
BUCKETS = [(-0.01, 0.0), (0.0, 0.1), (0.1, 0.25), (0.25, 0.5), (0.5, 1.01)]


def is_own_vehicle(box, width: int, height: int) -> bool:
    """The camera car's own roof / bonnet: a wide box that touches the bottom
    edge and spans the image centre (2026-12-02: the most "occluded" frames
    were user photospheres and new Google panoramas showing their own car)."""
    x0, _y0, x1, y1 = box
    return y1 >= 0.97 * height and x0 < width / 2 < x1 and (x1 - x0) >= 0.3 * width


def _cover(boxes, width: int, height: int) -> float:
    grid = np.zeros((GRID_H, GRID_W), dtype=bool)
    for x0, y0, x1, y1 in boxes:
        c0, c1 = int(math.floor(x0 / width * GRID_W)), int(math.ceil(x1 / width * GRID_W))
        r0, r1 = int(math.floor(y0 / height * GRID_H)), int(math.ceil(y1 / height * GRID_H))
        grid[max(r0, 0):min(r1, GRID_H), max(c0, 0):min(c1, GRID_W)] = True
    roi = grid[int(ROI_Y0 * GRID_H):, int(ROI_X0 * GRID_W):int(ROI_X1 * GRID_W)]
    return float(roi.mean())


def occlusion_of(boxes, width: int, height: int) -> tuple[float, float]:
    """(share of the road region covered by TRAFFIC, share covered by the
    camera car itself) for ``boxes`` = [(x0, y0, x1, y1), ...] in pixels. Pure."""
    own = [b for b in boxes if is_own_vehicle(b, width, height)]
    traffic = [b for b in boxes if not is_own_vehicle(b, width, height)]
    return _cover(traffic, width, height), _cover(own, width, height)


def _frames():
    sys.path.insert(0, os.path.join(ROOT, "ml"))
    from frame_quality import database_url
    from sqlalchemy import create_engine, text

    eng = create_engine(database_url())
    with eng.connect() as c:
        rows = c.execute(text("""
            SELECT id, latitude, longitude, heading, image_url,
                   COALESCE((analysis_metadata->>'dino_score')::float, dino_rqi_score) AS score,
                   COALESCE(analysis_metadata->'frame_quality'->>'usable', 'true') AS usable
            FROM street_view_images
            WHERE dino_rqi_score IS NOT NULL AND image_url IS NOT NULL
            ORDER BY id""")).fetchall()
    df = pd.DataFrame(rows, columns=["id", "lat", "lon", "heading", "image_url", "score", "usable"])
    df["path"] = df["image_url"].map(lambda u: os.path.join(IMAGE_DIR, os.path.basename(str(u))))
    df["usable"] = df["usable"].astype(str).str.lower() != "false"
    return df


def cmd_detect(args) -> None:
    from ultralytics import YOLO

    df = _frames()
    done = set(pd.read_csv(OUT_CSV)["id"]) if os.path.exists(OUT_CSV) else set()
    todo = df[~df["id"].isin(done) & df["path"].map(os.path.exists)]
    if args.limit:
        todo = todo.head(args.limit)
    print(f"{len(df)} scored frames, {len(done)} done, {len(todo)} to detect")
    model = YOLO(MODEL)
    header = not os.path.exists(OUT_CSV)
    for start in range(0, len(todo), args.batch):
        chunk = todo.iloc[start:start + args.batch]
        results = model.predict(list(chunk["path"]), conf=CONF, classes=list(VEHICLES),
                                device=args.device, verbose=False)
        out = []
        for fid, res in zip(chunk["id"], results):
            h, w = res.orig_shape
            boxes = res.boxes.xyxy.cpu().numpy().tolist() if res.boxes is not None else []
            occ, own = occlusion_of(boxes, w, h)
            out.append({"id": int(fid), "occ_road": round(occ, 4), "own_car": round(own, 4),
                        "n_vehicles": len(boxes)})
        pd.DataFrame(out).to_csv(OUT_CSV, mode="a", header=header, index=False)
        header = False
        if (start // args.batch) % 20 == 0:
            print(f"  {start + len(chunk)}/{len(todo)}", flush=True)
    print(f"wrote {OUT_CSV}")


def _neighbour_median(df: pd.DataFrame, radius_m: float = 40.0) -> np.ndarray:
    """Median score of the OTHER usable frames within ``radius_m`` whose camera
    bearing is within 45 deg (mod 180) — the same road, either direction."""
    lat0 = math.radians(47.5)
    xs = df["lon"].to_numpy() * 111_320 * math.cos(lat0)
    ys = df["lat"].to_numpy() * 111_320
    cells = defaultdict(list)
    for i, (x, y) in enumerate(zip(xs, ys)):
        cells[(int(x // radius_m), int(y // radius_m))].append(i)
    heads, scores = df["heading"].to_numpy(), df["score"].to_numpy()
    out = np.full(len(df), np.nan)
    for i, (x, y) in enumerate(zip(xs, ys)):
        cx, cy = int(x // radius_m), int(y // radius_m)
        near = []
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for j in cells.get((cx + dx, cy + dy), ()):
                    if j == i or math.hypot(xs[j] - x, ys[j] - y) > radius_m:
                        continue
                    d = abs((heads[j] - heads[i]) % 180)
                    if min(d, 180 - d) < 45:
                        near.append(scores[j])
        if len(near) >= 3:
            out[i] = float(np.median(near))
    return out


def cmd_report(args) -> None:
    occ = pd.read_csv(OUT_CSV).drop_duplicates("id", keep="last")
    df = _frames().merge(occ, on="id", how="inner")
    df = df[df["usable"] & df["score"].notna()].reset_index(drop=True)
    df["nbr"] = _neighbour_median(df)
    df["dev"] = df["score"] - df["nbr"]
    ok = df[df["nbr"].notna()]
    print(f"{len(df)} usable scored frames with occlusion, {len(ok)} with >= 3 neighbours")
    print(f"{'occ_road bucket':>16} {'frames':>7} {'share':>6} {'mean dev':>9} {'mean |dev|':>10}")
    for lo, hi in BUCKETS:
        b = ok[(ok["occ_road"] > lo) & (ok["occ_road"] <= hi)]
        if len(b):
            print(f"{f'({max(lo, 0):.2f}, {min(hi, 1):.2f}]':>16} {len(b):7d} {len(b) / len(ok):6.1%} "
                  f"{b['dev'].mean():+9.3f} {b['dev'].abs().mean():10.3f}")
    own = ok["own_car"] > 0.1
    print(f"own car in view (> 10 % of the road region): {int(own.sum())} frames "
          f"({own.mean():.1%}); mean dev {ok.loc[own, 'dev'].mean():+.3f}, "
          f"mean |dev| {ok.loc[own, 'dev'].abs().mean():.3f} vs {ok.loc[~own, 'dev'].abs().mean():.3f}")
    if args.sheet:
        from PIL import Image, ImageDraw, ImageOps

        top = df.sort_values("occ_road", ascending=False).head(24)
        sheet = Image.new("RGB", (4 * 300, 6 * 200), "white")
        for k, row in enumerate(top.itertuples()):
            try:
                im = ImageOps.fit(Image.open(row.path).convert("RGB"), (300, 200))
            except Exception:
                continue
            d = ImageDraw.Draw(im)
            d.rectangle([0, 0, 190, 16], fill="black")
            d.text((3, 3), f"#{row.id} occ {row.occ_road:.2f} dev {row.dev:+.2f}", fill="yellow")
            sheet.paste(im, ((k % 4) * 300, (k // 4) * 200))
        sheet.save(SHEET, quality=80)
        print(f"sheet: {SHEET}")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    d = sub.add_parser("detect")
    d.add_argument("--batch", type=int, default=32)
    d.add_argument("--device", default="mps")
    d.add_argument("--limit", type=int, default=0)
    r = sub.add_parser("report")
    r.add_argument("--sheet", action="store_true", help="contact sheet of the 24 most occluded frames")
    args = ap.parse_args()
    {"detect": cmd_detect, "report": cmd_report}[args.cmd](args)


if __name__ == "__main__":
    main()
