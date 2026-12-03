"""Round 2 (T-131): 100 NEW owner-labelled Budapest frames (none within 150 m of
round-1 targets), two sheet variants: plain (as round 1) and help (+ CLAHE lane with
resolved YOLO defect outlines, + top-down view of the camera lane)."""
import json, math, os, random, sys
import numpy as np, pandas as pd, cv2
from PIL import Image, ImageDraw, ImageFont
W = "/Users/i/Dev/smooth-route/.claude/worktrees/analysis-layer"
K = os.path.dirname(os.path.abspath(__file__)); OUT = K.replace("aipilot2_key", "aipilot2")
sys.path.insert(0, W + "/ml"); import extract_features_v2 as E
from ultralytics import YOLO
yolo = YOLO("/Users/i/Dev/smooth-route/data/models/yolov8m-seg-best-20260105.pt")
NAMES = ["long_crack","trans_crack","alligator_crack","pothole","patch","degradation","shadow","manhole","marking"]
HU = {"pothole":"kátyú","alligator_crack":"repedésháló","trans_crack":"keresztrepedés","long_crack":"hosszrepedés",
      "patch":"folt","degradation":"kopás/morzsolódás","manhole":"akna","marking":"felfestés","shadow":"árnyék"}
COL = {"pothole":(255,40,40),"alligator_crack":(255,140,0),"trans_crack":(255,220,0),"long_crack":(255,220,0),
       "patch":(80,160,255),"degradation":(200,80,255),"manhole":(150,150,150),"marking":(150,150,150),"shadow":(150,150,150)}
PRIO = ["manhole","marking","shadow","pothole","alligator_crack","trans_crack","long_crack","patch","degradation"]

d = pd.read_csv(W + "/ml/cache/dataset_v2.csv").merge(pd.read_csv(W + "/ml/image_coords.csv"), on="image_filename")
F = np.load(W + "/ml/cache/feats_v2_small.npz"); X = np.hstack([F["cls"], F["patch"]]).astype(np.float32)
keep = (d["rqi"].between(1, 4)) & (d["is_road_prob"] >= 0.5)
d = d[keep].reset_index(drop=True); X = X[keep.values]; X /= np.linalg.norm(X, axis=1, keepdims=True) + 1e-9
d["grade"] = 6 - d["rqi"]; NAMESG = {5:"Kiváló",4:"Jó",3:"Közepes",2:"Rossz"}
old = json.load(open(K.replace("aipilot2_key", "aipilot_key") + "/key.json"))
oldf = set(k["file"] for k in old); oldidx = [i for i in d.index if d.image_filename[i] in oldf]
def metres(i, j): return math.hypot((d.lat[i]-d.lat[j])*111000, (d.lon[i]-d.lon[j])*75000)
rng = random.Random(7); bp = d[(d.area == "budapest") & ~d.image_filename.isin(oldf)]; oldidx = set(oldidx)
want = {5: 3, 2: 21, 3: 38, 4: 38}; targets = []
for g, n in want.items():
    idx = list(bp.index[bp.grade == g]); rng.shuffle(idx); picked = []
    for i in idx:
        if i not in oldidx and all(metres(i, j) > 60 for j in picked + targets): picked.append(i)
        if len(picked) == n: break
    targets += picked
tset = set(targets) | set(oldidx)

def lane_crop(im, w):
    im = im.crop((0, int(im.height*0.42), im.width, im.height)); return im.resize((w, int(im.height*w/im.width)), Image.LANCZOS)
def clahe(rgb):
    lab = cv2.cvtColor(rgb, cv2.COLOR_RGB2LAB); l, a, b = cv2.split(lab)
    l = cv2.createCLAHE(clipLimit=2.5, tileGridSize=(8, 8)).apply(l); return cv2.cvtColor(cv2.merge((l, a, b)), cv2.COLOR_LAB2RGB)
def defects(path, rgb):
    r = yolo(path, conf=0.3, verbose=False)[0]; H, Wd = rgb.shape[:2]
    owner = np.full((H, Wd), -1, np.int16); found = {}
    if r.masks is not None:
        cls = r.boxes.cls.cpu().numpy().astype(int)
        per = {}
        for poly, c in zip(r.masks.xy, cls):
            if len(poly) < 3: continue
            m = per.setdefault(NAMES[c], np.zeros((H, Wd), np.uint8)); cv2.fillPoly(m, [poly.astype(np.int32)], 1)
        for name in reversed(PRIO):                    # lowest priority first, highest overwrites
            if name in per: owner[per[name] > 0] = PRIO.index(name)
    out = clahe(rgb).copy(); y0 = int(H*0.42); roi = np.zeros((H, Wd), bool); roi[y0:] = True
    for k, name in enumerate(PRIO):
        m = ((owner == k) & roi).astype(np.uint8)
        if not m.any(): continue
        cnts, _ = cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        cv2.drawContours(out, [c for c in cnts if cv2.contourArea(c) > 20], -1, COL[name], 2)
        if name not in ("manhole","marking","shadow"): found[HU[name]] = round(100*m.sum()/roi.sum(), 1)
    return out, found
def topdown(rgb, w=300, h=420):
    H, Wd = rgb.shape[:2]
    src = np.float32([[Wd*0.12, H], [Wd*0.88, H], [Wd*0.58, H*0.55], [Wd*0.42, H*0.55]])
    dst = np.float32([[0, h], [w, h], [w, 0], [0, 0]])
    return cv2.warpPerspective(clahe(rgb), cv2.getPerspectiveTransform(src, dst), (w, h))

font = ImageFont.truetype("/System/Library/Fonts/Supplemental/Arial Bold.ttf", 26)
small = ImageFont.truetype("/System/Library/Fonts/Supplemental/Arial Bold.ttf", 20)
key = []; order = targets[:]; rng.shuffle(order)
for k, t in enumerate(order, start=1):
    tid = f"U{k:03d}"; sims = X @ X[t]; refs = {}
    for g in (2, 3, 4, 5):
        refs[g] = next(i for i in np.argsort(-sims) if d.grade[i] == g and i not in tset and metres(i, t) > 300)
    path = E.find_image(d.image_filename[t]); im = Image.open(path).convert("RGB"); rgb = np.array(im)
    tgt = lane_crop(im, 900); thumbs = {g: lane_crop(Image.open(E.find_image(d.image_filename[i])).convert("RGB"), 440) for g, i in refs.items()}
    th = max(x.height for x in thumbs.values())
    def base(extra_h):
        sh = Image.new("RGB", (1830, 40 + max(tgt.height, 2*(th+40)) + 10 + extra_h), (20, 20, 20)); dr = ImageDraw.Draw(sh)
        dr.text((10, 8), f"{tid} – EZT ÉRTÉKELD", font=font, fill=(255, 210, 0)); sh.paste(tgt, (10, 40))
        for n, g in enumerate((5, 4, 3, 2)):
            x = 930 + (n % 2)*450; y = 40 + (n // 2)*(th + 40)
            dr.text((x, y - 4), f"Minta: {NAMESG[g]} ({g})", font=small, fill=(200, 230, 255)); sh.paste(thumbs[g], (x, y + 24))
        return sh, dr
    sh, _ = base(0); sh.save(f"{OUT}/sheets_plain/{tid}.jpg", quality=86)
    ov, found = defects(path, rgb); ovc = Image.fromarray(ov).crop((0, int(ov.shape[0]*0.42), ov.shape[1], ov.shape[0]))
    ovc = ovc.resize((900, int(ovc.height*900/ovc.width))); td = Image.fromarray(topdown(rgb))
    sh, dr = base(max(ovc.height, td.height) + 70); y = sh.height - max(ovc.height, td.height) - 30
    dr.text((10, y - 30), "Segéd: árnyékjavított sáv + gépi hibajelölés (a hibák kb. negyedét találja meg!)", font=small, fill=(180, 255, 180))
    sh.paste(ovc, (10, y)); dr.text((930, y - 30), "Segéd: a kamera előtti sáv felülnézetben", font=small, fill=(180, 255, 180)); sh.paste(td, (930, y))
    txt = "Gépi jelölés a sávban: " + (", ".join(f"{k} {v}%" for k, v in found.items()) if found else "nem talált hibát")
    dr.text((1250, y + 10), "\n".join([txt[i:i+40] for i in range(0, len(txt), 40)]), font=small, fill=(230, 230, 230))
    sh.save(f"{OUT}/sheets_help/{tid}.jpg", quality=86)
    key.append({"id": tid, "file": d.image_filename[t], "owner": int(d.grade[t]), "yolo": found})
json.dump(key, open(K + "/key.json", "w"), indent=1)
print(len(key), pd.Series([k["owner"] for k in key]).value_counts().to_dict())
