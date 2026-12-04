"""AI-labelling pilot (T-131): 100 owner-labelled Budapest frames, each shown as a
blind task sheet: the target's lower part (camera lane) + 4 owner-graded reference
frames (one per level 2..5), chosen as the most similar scenes in DINO feature space,
>= 300 m from the target and never among the targets."""
import json, math, os, random, sys
import numpy as np, pandas as pd
from PIL import Image, ImageDraw, ImageFont

W = "/Users/i/Dev/smooth-route/.claude/worktrees/analysis-layer"
OUT = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, W + "/ml")
import extract_features_v2 as E

d = pd.read_csv(W + "/ml/cache/dataset_v2.csv").merge(pd.read_csv(W + "/ml/image_coords.csv"), on="image_filename")
F = np.load(W + "/ml/cache/feats_v2_small.npz")
X = np.hstack([F["cls"], F["patch"]]).astype(np.float32)
keep = (d["rqi"].between(1, 4)) & (d["is_road_prob"] >= 0.5)
d = d[keep].reset_index(drop=True); X = X[keep.values]
X /= np.linalg.norm(X, axis=1, keepdims=True) + 1e-9
d["grade"] = 6 - d["rqi"]            # product scale: 5 Kiváló .. 2 Rossz
NAMES = {5: "Kiváló", 4: "Jó", 3: "Közepes", 2: "Rossz"}

rng = random.Random(42)
bp = d[d["area"] == "budapest"]
want = {5: 3, 2: 25, 3: 36, 4: 36}
targets = []
for g, n in want.items():
    idx = list(bp.index[bp["grade"] == g]); rng.shuffle(idx)
    picked = []
    for i in idx:                     # spread out: >= 150 m between targets
        if all(math.dist((d.lat[i], d.lon[i]), (d.lat[j], d.lon[j])) * 111000 > 150 for j in picked + targets):
            picked.append(i)
        if len(picked) == n: break
    targets += picked
tset = set(targets)

def metres(i, j):
    return math.hypot((d.lat[i] - d.lat[j]) * 111000, (d.lon[i] - d.lon[j]) * 75000)

def crop(path, w=900):
    im = Image.open(path).convert("RGB")
    im = im.crop((0, int(im.height * 0.42), im.width, im.height))   # lower part: the lane
    return im.resize((w, int(im.height * w / im.width)), Image.LANCZOS)

font = ImageFont.truetype("/System/Library/Fonts/Supplemental/Arial Bold.ttf", 26)
small = ImageFont.truetype("/System/Library/Fonts/Supplemental/Arial Bold.ttf", 22)
os.makedirs(OUT + "/sheets", exist_ok=True)
key, anchors_used = [], {}
order = targets[:]; rng.shuffle(order)
for k, t in enumerate(order, start=1):
    tid = f"T{k:03d}"
    sims = X @ X[t]
    refs = {}
    for g in (2, 3, 4, 5):
        cand = [i for i in np.argsort(-sims) if d.grade[i] == g and i not in tset and metres(i, t) > 300]
        refs[g] = cand[0]
    tgt = crop(E.find_image(d.image_filename[t]), 900)
    thumbs = {g: crop(E.find_image(d.image_filename[i]), 440) for g, i in refs.items()}
    th = max(im.height for im in thumbs.values())
    H = 40 + tgt.height + 50 + th + 40
    sheet = Image.new("RGB", (900 + 900 + 30, max(H, 40 + tgt.height + 20)), (20, 20, 20))
    # left: target, right: 2x2 references
    sheet = Image.new("RGB", (900 + 20 + 2 * 440 + 10, 40 + max(tgt.height, 2 * (th + 40)) + 10), (20, 20, 20))
    dr = ImageDraw.Draw(sheet)
    dr.text((10, 8), f"{tid} – EZT ÉRTÉKELD", font=font, fill=(255, 210, 0))
    sheet.paste(tgt, (10, 40))
    for n, g in enumerate((5, 4, 3, 2)):
        x = 900 + 20 + (n % 2) * 450; y = 40 + (n // 2) * (th + 40)
        dr.text((x, y - 4), f"Minta: {NAMES[g]} ({g})", font=small, fill=(200, 230, 255))
        sheet.paste(thumbs[g], (x, y + 24))
    sheet.save(f"{OUT}/sheets/{tid}.jpg", quality=86)
    key.append({"id": tid, "file": d.image_filename[t], "owner": int(d.grade[t]),
                "refs": {str(g): d.image_filename[i] for g, i in refs.items()}})
json.dump(key, open(OUT + "/key.json", "w"), indent=1)     # answer key: never shown to labellers
print(len(key), pd.Series([k["owner"] for k in key]).value_counts().to_dict())
