# AI labelling pilot with anchored references (T-131, 2026-12-03)

Research scripts, not part of the pipeline. Paths inside point at the session
scratchpad where the run happened; edit `OUT`/`W` before re-running.

- `make.py` — 100 owner-labelled Budapest frames (97 after spacing), blind task
  sheets: camera-lane crop + 4 owner-graded look-alike references (DINO nearest,
  > 300 m away, never a target). Writes the answer key separately.
- `prompt.md` — labeller instructions (scale, owner rules, JSON output).
- `run_codex.sh <model>` — Codex batches of 25 sheets (`-i` attachments).
- `model_oof.py` — the champion recipe's honest nested spatial-CV grade per target.
- `score.py` — QWK/MAE/bias vs owner, vs model, agreement filter, paired bootstrap.

Results: [docs/MODEL_EXPERIMENTS.md](../../docs/MODEL_EXPERIMENTS.md), Era 21.
