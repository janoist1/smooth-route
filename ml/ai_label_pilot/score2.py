import glob, json, math, os, re
import numpy as np
from sklearn.metrics import cohen_kappa_score as kappa
K = os.path.dirname(os.path.abspath(__file__)); O = K.replace("aipilot2_key", "aipilot2/out")
key = {k["id"]: k["owner"] for k in json.load(open(K + "/key.json"))}
oof = json.load(open(K + "/model_oof.json")); model = {i: v["model_grade"] for i, v in oof.items()}
def load(pattern):
    out = {}
    for f in sorted(glob.glob(O + "/" + pattern)):
        t = open(f).read(); m = re.search(r"\[\s*\{.*\}\s*\]", t, re.S)
        if m:
            for r in json.loads(m.group(0)): out[r["id"]] = float(r["grade"])
    return out
def rnd(x): return int(math.ceil(x - 0.5))      # half steps toward worse (round-1 rule)
def q(ids, p): return kappa([key[i] for i in ids], [p[i] for i in ids], weights="quadratic", labels=[2,3,4,5])
def st(ids, p):
    y = np.array([key[i] for i in ids]); x = np.array([p[i] for i in ids])
    return f"n={len(ids)} QWK {q(ids, p):.3f} exact {np.mean(x==y):.2f} MAE {np.mean(abs(x-y)):.2f} bias {np.mean(x-y):+.2f}"
ids_all = sorted(key)
print("model        ", st(ids_all, model))
rng = np.random.default_rng(0)
for lab in ("claude", "gpt-6.2-sol", "gpt-6.2-astra"):
    for var in ("plain", "help"):
        s = load(f"codex_{lab}_{var}_*.json") if lab != "claude" else load(f"claude_{var}.json")
        ids = sorted(i for i in s if i in key)
        if not ids: continue
        p = {i: rnd(s[i]) for i in ids}
        d = [q(b, p) - q(b, model) for b in (list(rng.choice(ids, len(ids))) for _ in range(1000))]
        print(f"{lab:14s} {var:5s}", st(ids, p), f"| vs model {np.mean(d):+.3f} [{np.percentile(d,2.5):+.3f}, {np.percentile(d,97.5):+.3f}]")
sol = load("codex_gpt-6.2-sol_plain_*.json"); ms = {i: v["model_score"] for i, v in oof.items()}
for w in (0.3, 0.5):
    ens = {i: rnd(w * sol[i] + (1 - w) * ms[i]) for i in ids_all}
    print(f"sol*{w}+model avg", st(ids_all, ens))
p = {i: rnd(sol[i]) for i in ids_all}; agree = [i for i in ids_all if p[i] == model[i]]
print("sol==model", len(agree), "->", st(agree, model))
dis = [i for i in ids_all if p[i] != model[i]]
print("disagree", len(dis), "model right", sum(model[i]==key[i] for i in dis), "sol right", sum(p[i]==key[i] for i in dis))
