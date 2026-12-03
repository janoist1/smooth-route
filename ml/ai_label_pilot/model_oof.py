"""Champion recipe, official nested spatial CV on the current labels: OOF class
for the pilot targets (honest: each target is predicted by a model that never
saw its 1 km cell)."""
import json, os, sys
import numpy as np, pandas as pd, joblib
from sklearn.base import clone
W = "/Users/i/Dev/smooth-route/.claude/worktrees/analysis-layer"
sys.path.insert(0, W + "/ml")
import spatial_cv as S
from save_model_v2 import ROAD_PROB_MIN, DROP_RQI5, build_features
K = os.path.dirname(os.path.abspath(__file__))
art = joblib.load(W + "/ml/cache/rqi_model.joblib")
X = build_features(art["feature_recipe"]["name"], "small")
df = pd.read_csv(W + "/ml/cache/dataset_v2.csv")
keep = df["is_road_prob"].values >= ROAD_PROB_MIN
if DROP_RQI5: keep &= ~np.isin(df["rqi"].values, S.DROPPED_LEVELS)
X, df = X[keep], df[keep].reset_index(drop=True)
y, yc = df["manual_rqi"].values.astype(float), df["rqi"].values.astype(int)
c = S.load_coords(df["image_filename"]); g = S.grid_cells(c["lat"].values, c["lon"].values)
head = art["pipeline"].steps[-1][1]
res = S.nested_spatial_cv(X, y, yc, g, lambda: clone(head))
pos = {f: i for i, f in enumerate(df["image_filename"])}
key = json.load(open(K + "/key.json"))
out = {k["id"]: {"model_grade": int(6 - res["pred"][pos[k["file"]]]),
                 "model_score": float(6 - res["oof"][pos[k["file"]]])} for k in key if k["file"] in pos}
json.dump(out, open(K + "/model_oof.json", "w"), indent=1)
print(len(out), "targets with OOF")
