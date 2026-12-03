import glob, json, math, os, re, sys
import numpy as np
from sklearn.metrics import cohen_kappa_score as kappa
K = os.path.dirname(os.path.abspath(__file__)); O = K.replace("aipilot_key", "aipilot/out")
key = {k["id"]: k["owner"] for k in json.load(open(K + "/key.json"))}
oof = json.load(open(K + "/model_oof.json"))

def load(pattern):
    out = {}
    for f in sorted(glob.glob(O + "/" + pattern)):
        t = open(f).read()
        m = re.search(r"\[\s*\{.*\}\s*\]", t, re.S)
        if not m: continue
        for r in json.loads(m.group(0)):
            out[r["id"]] = (float(r["grade"]), r.get("confidence", ""))
    return out

def rnd(x, up=True): return int(math.floor(x + 0.5)) if up else int(math.ceil(x - 0.5))
def stats(ids, pred):
    y = [key[i] for i in ids]; p = [pred[i] for i in ids]
    return dict(n=len(ids), qwk=round(kappa(y, p, weights="quadratic", labels=[2,3,4,5]), 3),
                exact=round(np.mean(np.equal(y, p)), 3), mae=round(np.mean(np.abs(np.subtract(y, p))), 3),
                bias=round(np.mean(np.subtract(p, y)), 2))
model = {i: v["model_grade"] for i, v in oof.items()}
srcs = {"claude": load("claude.json"), "sol": load("codex_gpt-6.2-sol_*.json"), "astra": load("codex_gpt-6.2-astra_*.json")}
print("model      ", stats(sorted(key), model))
for name, s in srcs.items():
    ids = sorted(i for i in s if i in key)
    if not ids: continue
    for up in (True, False):
        pred = {i: rnd(s[i][0], up) for i in ids}
        print(f"{name:6s} {'half-up  ' if up else 'half-down'}", stats(ids, pred), "| model same ids", stats(ids, model)["qwk"])
    pred = {i: rnd(s[i][0], False) for i in ids}
    agree = [i for i in ids if pred[i] == model[i]]
    print(f"   agree with model: {len(agree)}/{len(ids)} ->", stats(agree, model) if agree else "-")
    conf = [i for i in ids if s[i][1] in ("high", "medium")]
    print(f"   high/medium conf:", stats(conf, pred) if conf else "-")
# ensemble: mean of available AI scores + model score
allai = {i: [s[i][0] for s in srcs.values() if i in s] for i in key}
ens = {i: rnd((np.mean(v) + oof[i]["model_score"]) / 2, False) for i, v in allai.items() if v}
print("AI-mean+model avg", stats(sorted(ens), ens))
aim = {i: rnd(np.mean(v), False) for i, v in allai.items() if len(v) == len(srcs)}
if aim: print("AI mean (all 3)", stats(sorted(aim), aim))
print("owner dist", {g: sum(1 for v in key.values() if v == g) for g in (2,3,4,5)})

# paired bootstrap: AI (half-down) minus model, QWK
rng = np.random.default_rng(0); ids = sorted(key)
for name, s in srcs.items():
    p = {i: rnd(s[i][0], False) for i in ids}
    d = []
    for _ in range(2000):
        b = rng.choice(ids, len(ids))
        y = [key[i] for i in b]
        d.append(kappa(y, [p[i] for i in b], weights="quadratic", labels=[2,3,4,5])
                 - kappa(y, [model[i] for i in b], weights="quadratic", labels=[2,3,4,5]))
    print(name, "dQWK vs model", round(float(np.mean(d)), 3), np.round(np.percentile(d, [2.5, 97.5]), 3))
# confusion for sol
from collections import Counter
p = {i: rnd(srcs["sol"][i][0], False) for i in ids}
print("sol confusion owner->ai", sorted(Counter((key[i], p[i]) for i in ids).items()))
