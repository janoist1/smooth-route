# Model experiments: what we tried and what we learned

*Updated 2026-11-26.* The decision log behind the live RQI model. How to run the
pipeline and the gate: [ml/README.md](../ml/README.md). Terms: [GLOSSARY.md](GLOSSARY.md).

> **Numbering.** The product scale is 5 = Kiváló … 1 = Nagyon rossz
> ([shared/rqi_scale.json](../shared/rqi_scale.json)). The model and every number in
> this file use the **old (severity) numbering, 1 = Kiváló, 2 = Jó, 3 = Közepes,
> 4 = Rossz** (product value = 6 − old). Where it helps, classes are named instead.
> "Bad road" = Közepes or worse. Metrics (QWK, MAE, AUC) are identical in either
> numbering.

## TL;DR — where we are

- **Live model (since 2026-12-04, Era 23):** frozen DINOv2-base, two views (CLS +
  mean patch token at 224, plus block-8 token mean/std over the road half of the whole
  frame at 588×392) → SVR-RBF → tuned cut-points + isotonic P(bad) calibrator
  (`ml/cache/rqi_model.joblib`, ~0.19 s/frame on the Mac). Before: DINOv2-small CLS +
  patch.
- **Honest quality** (spatial CV, streets never seen in training; 2498 labels,
  `ml/model_card.json`): **QWK 0.785, MAE 0.372, exact 64%, ±1 99.2%, bad-road AUC
  0.916.** In a new region: QWK 0.69 / AUC 0.81. Budapest is the weak spot (QWK 0.48,
  AUC 0.79 within the city). (The 2026-11-18 numbers, QWK 0.774 / AUC 0.934, were on
  1903 easier labels.)
- **On the map** the unit is a ~200 m road segment (median frame score): QWK 0.82,
  MAE 0.32, bad-road AUC 0.94, with a calibrated three-level confidence (Era 7).
- **Challengers:** many variants land within noise of the champion. Two pass the gate
  as "measurably better" but are **not promoted**: a dinov2-base two-view model
  (+0.021 QWK, 11× inference cost, Era 8) and champion + VLM attributes (+0.031 QWK,
  needs a VLM call per frame, Era 9).
- **What moves the needle now is labels**, not models: more places, Budapest, a fixed
  holdout region, a sharper Jó definition.
- **External data** (StreetSurfaceVis, Era 16) helps only in a region the model has
  never seen (+0.05 QWK), not on the official measure and not in Budapest; not
  promoted. Within one road type the model separates classes poorly: it leans on the
  scene.
- **Era 23 (2026-12-04):** the Era 8 dinov2-base two-view candidate, re-measured on
  2498 labels, passes the paired gate more clearly than before (ΔQWK +0.016
  [+0.004, +0.029], ΔMAE −0.026, CI > 0 on 5/6 shifted grids). **Promoted
  2026-12-04**; all frames rescored on the Mac (~72 min in 15-min chunks).
- **Defect polygons (YOLO, Era 22/24):** production checkpoint kept. Retraining on
  our 298 frames ties it; pretraining on RDD2022 (36k public road-damage frames)
  makes it worse (damage F1 0.49 vs 0.56). The limit is our own labelled frames.

| Component | Status | Role |
|---|---|---|
| v2 RQI engine (`rqi_model.joblib` + `dino_service.py`) | **live** | the map's RQI + P(bad) |
| Segment aggregation (`segment_aggregation.json`, `road_segments`) | **live** | the map's road colours + confidence |
| YOLO damage segmenter (`road_analyzer.py`) | live | damage polygons on the detail card only |
| `ml/legacy/` (v1 Ridge scripts) | reference | superseded by v2 |
| FastSAM preprocessing (`preprocessing.py`) | quarantined | review-page diagnostic only, never on the RQI path |
| Hand-written heuristic, web DINO head training | removed | dead ends (Eras 1, 4) |

## Eras 1–4 — what did not work

| Era | Approach | Why it was dropped |
|---|---|---|
| 1 | Hand-written image rules (edge density, texture variance, patch density) | Shadows, wet asphalt and asphalt colour fooled it; endless hand-tuning. Code removed. |
| 2 | YOLOv8 damage segmentation → damage % → RQI | Good polygons, weak RQI: misses wavy/fatigued surfaces. Kept for "what is wrong?", not "how bad?". |
| 3 | FastSAM road masking before the model | Unreliable masks; the raw frame works better. Never on the RQI path. |
| 4 | Frozen DINOv2 + classifier head, trained from the web UI | Right backbone, wrong recipe: ordinal scale as plain classes, no augmentation/stratified CV, "best" checkpoint picked on a tiny noisy split. |

## Era 5 — the clean `ml/` pipeline (2026-07)

- **v1:** frozen DINOv2-small + Ridge, stratified 5-fold CV, 1238 images: QWK 0.83.
  Labels are learnable without re-annotation.
- **v2 (the live model):** three measurable fixes.
  1. **Data recovery:** 676 labelled images missing on disk were re-downloaded from
     Street View with a capture-date guard (only panoramas that existed at labelling
     time): 1238 → **1903 images**.
  2. **Head + features:** SVR-RBF won a 35-cell grid; mean patch token appended to
     CLS. TTA, bottom crop, CLIP and dinov2-base added nothing.
  3. **Tuned cut-points + calibration:** learned class borders instead of .5 rounding;
     isotonic P(bad) calibrator.
- **DINOv3 ViT-S/16:** slightly worse on every metric and failed the gate → v2 stays.

The v2 numbers reported then (QWK 0.889 / MAE 0.195 / AUC 0.970) came from a random
5-fold CV and are **inflated by spatial leakage** — see Era 6. Never cite them.

## Era 6 — honest measurement: spatial CV (2026-11-18)

**The leak.** Frames are ~10 m apart on the same street; a random split puts a test
frame's near-twin in training. A GPS-only k-NN (no image) scored QWK 0.884 on random
CV — almost the champion. On spatial CV it drops to 0.60 while the image model keeps
0.77, so the model does learn the road surface.

**Protocol (now official, `ml/spatial_cv.py`):** coordinates for all 1903 images
(`ml/image_coords.csv`), 1 km grid cells, StratifiedGroupKFold(5), seed 42,
cut-points tuned in a nested inner spatial CV. Why 1 km: the label variogram rises
until ~1 km and is flat from 1 to 5 km; the cell-size curve flattens between 500 m
and 1 km (QWK 0.83 at 200 m, 0.79 at 500 m–1 km, 0.77 at 2 km, 0.66 leaving a whole
region out). 95% cell-bootstrap CI for the champion: QWK [0.69, 0.83], MAE
[0.34, 0.46], AUC [0.89, 0.97].

**Gate** (`ml/evaluate_artifact.py`): QWK ≥ 0.774, MAE ≤ 0.405, AUC ≥ 0.934; to
replace the champion the paired ΔQWK 95% CI must be above 0.

**Challenger grid on spatial CV** (7 feature sets × 5 heads × 3 backbones + last-2-
block fine-tune): everything sensible lands at QWK 0.77–0.80 and no challenger is
measurably better once checked on shifted grids. The ordinal-logistic head ties the
SVR (0.775) and is a cheap fallback.

**Where it fails.**

| Region (same OOF predictions) | n | QWK | AUC | Left out entirely: QWK / AUC |
|---|---|---|---|---|
| Budapest (VII–VIII.) | 229 | 0.40 | **0.78** | **0.23** / 0.76 |
| Törökbálint–Budaörs | 665 | 0.57 | 0.93 | 0.62 / 0.94 |
| Székesfehérvár | 359 | 0.56 | 0.93 | 0.41 / 0.87 |
| Tapolca area | 650 | 0.70 | 0.91 | 0.37 / 0.72 |

Budapest has 229 images from one district and no Kiváló label; urban scenes (tram
rails, setts, parked cars, shadow) differ from rural ones. Per class, recall is
Kiváló 0.83, **Jó 0.43**, Közepes 0.67, Rossz 0.60; errors are almost always one
class off (no Kiváló↔Rossz confusion).

**Recommendations (still open):** a fixed independent holdout region; many places
with few frames each (100–200 m apart), especially Budapest incl. excellent roads;
a sharper Jó definition (second annotator on ~200 frames); measure at segment level
(done in Era 7).

## Era 7 — segment-level aggregation (2026-11-26)

The map shows ~200 m road segments, so we measured segments under the same spatial
protocol (`ml/segment_eval.py`; recipe: `ml/segment_recipe.json`, applied by
`backend/config/segment_aggregation.json`). Segment truth = median human label;
cut-points re-tuned for aggregated scores on training folds only.

| Unit | QWK | MAE | exact | bad-road AUC |
|---|---|---|---|---|
| single frame | 0.780 | 0.404 | 61% | 0.940 |
| **200 m segment, median score** | **0.843** | **0.292** | **71%** | **0.968** |

- **Length matters more than the aggregator.** Median, mean, trimmed mean and mean
  P(bad) are within noise; majority vote of frame classes is clearly worse. The gain
  over a single frame is measurable from 200 m (+0.079 [+0.029, +0.119]).
- **Why the gain is modest:** errors of neighbouring frames are correlated (0.65 at
  10 m, 0.42 at 50 m, 0.19 at 200 m) — the model misjudges a stretch, not a frame.
- **Confidence** = f(frames, score spread, distance of the score from the nearest
  cut-point). The margin carries almost all the signal. Levels on the map:

  | level | share of road | class correct | good/bad wrong |
  |---|---|---|---|
  | high (≥ 0.80) | 19% | 0.93 | 0% |
  | medium | 56% | 0.69 | 9% |
  | low (< 0.55) | 25% | 0.58 | 23% |

- **Frame spacing.** Thinning the labelled runs: 20–30 m is as good as today's 10 m;
  **50 m everywhere + a 30 m second pass on low-confidence segments** matches 10 m
  with 26% of the frames (uniform 30 m: 33%). Re-visiting only bad segments is
  harmful. Defects 1–2 frames long (15% of bad road) are hidden by a 200 m median
  even with dense frames; showing them needs a separate frame-level layer.
- **Regions:** a regional score offset survives aggregation (Tapolca); Budapest does
  not improve (QWK 0.44 → 0.34 on 13 segments) — its problem is the good/bad call.
- **Image age** cannot be fitted: labels describe the image, and repeat captures
  disagree as often months apart as years apart. Age stays a product rule (show the
  capture date; the confidence age factor only after 3 years).

Limits: 19.5 km of road, 35 cells, wide CIs (QWK ±0.08); segment length and level
thresholds were chosen after seeing these tables.

## Era 8 — higher-resolution road features (2026-11-26)

Question: does the 224×224 centre crop lose crack-scale texture? (`ml/extract_features_hires.py`,
`ml/experiments_hires.py`, 170 cells, paired against the champion; "measurably
better" = CI > 0 on the official grid **and** on ≥ 4 of 6 shifted grids.)

- **Refuted.** Road-only DINOv2 features get *worse* with resolution (bottom half:
  QWK 0.781 at 0.5× → 0.761 at 1× → 0.745 at 2×). The signal comes from the scene,
  not crack texture.
- A **second, wider view** helps a little at any resolution (full frame at 336×224
  gains as much as at 588×392, ~+0.02 on the official grid, ~+0.01 across shifts).
- **YOLO damage features add nothing** (alone QWK 0.54–0.62; stacked +0.004 n.s.).
- **One candidate qualifies:** dinov2-base cls+patch + full frame at 588×392
  (block-8 mean+std): QWK 0.796 / MAE 0.382 / AUC 0.940, ΔQWK +0.021 [+0.001,
  +0.040], 4/6 shifted grids. **Not promoted:** smallest margin the rule allows,
  ~11× inference (186 vs 17 ms/frame), Közepes recall drops 0.68 → 0.57. Saved as
  `ml/cache/rqi_model_candidate.joblib` (backend parity verified,
  `ml/check_backend_parity.py`). Re-measure on the holdout region first.

## Era 9 — VLM attributes as features (2026-11-26)

Fable (Claude VLM) workers described all 1903 frames with 15 fixed pavement
attributes (`ml/vlm_attribute_prompt.md`; blinded batches, anchor leakage found
and fixed). Code: `ml/vlm_attributes.py`, `ml/vlm_feature_eval.py`.

| Candidate (official spatial CV) | QWK | MAE | AUC | ΔQWK [95% CI] |
|---|---|---|---|---|
| champion | 0.774 | 0.405 | 0.934 | – |
| VLM's own RQI guess as the prediction | 0.613 | 0.490 | 0.796 | −0.161 |
| attributes alone → ridge | 0.777 | 0.377 | 0.919 | +0.002 |
| **champion score + attributes → ridge (gate artifact)** | **0.805** | **0.344** | **0.940** | **+0.031 [+0.006, +0.056]** |
| same, attributes distilled from DINO (no VLM) | 0.758–0.787 | | | −0.016 … +0.012 |

- **First measurably better challenger:** CI > 0 on 4 of 5 shifted grids; Jó recall
  0.43 → 0.56. The gain is on sealed-crack motorways (expert says Jó, DINO says
  Kiváló), rural lanes and dappled shadow. Budapest does not improve.
- **Not promoted:** it needs one VLM call per frame (~1.3 k tokens); distillation
  into DINO heads keeps none of the gain. Candidate:
  `ml/cache/rqi_model_vlm_candidate.joblib`. Cheaper next tests: VLM only on unsure
  frames, or 1–2 frames per segment.
- **By-product:** `data/vlm/label_audit.csv`, 60 frames for the owner to re-check
  (incl. 9 pixel-identical pairs with different labels); served by the label queue's
  re-check mode.
- **AI-labelling pilot (T-4, earlier):** VLM labellers agreed with the expert at QWK
  0.63 / 0.72, below the model itself (0.84) → no VLM labelling at scale.

## Era 10 — unlabelled frames: regional normalisation, self-training (2026-11-26)

Can the ~15k unlabelled frames fix regional generalisation? (`ml/semisup_regional.py`;
champion recipe, official spatial CV **and** leave-one-area-out (LORO), paired vs
champion; frame positions from Postgres into gitignored `ml/cache/frame_meta.csv`.)
Regional offset = mean predicted − mean true score of an area when that area is
left out (severity units, + = predicted worse). For the champion: Budapest −0.35,
Törökbálint +0.27, Székesfehérvár +0.48, Tapolca −0.32. The model pulls a new
region towards the training average.

| Candidate | spatial ΔQWK [95% CI] | LORO QWK (champion 0.663) | LORO ΔQWK [95% CI] |
|---|---|---|---|
| features − area mean (± whitening) | −0.094 / −0.085 (sig.) | 0.430 / 0.419 | −0.23 / −0.24 (sig.) |
| features − mean of frames within 1 / 3 km | −0.18 … −0.21 (sig.) | 0.28–0.49 | −0.18 … −0.39 (sig.) |
| [features, features − area / 3 km mean] | +0.003 / +0.008 (n.s.) | 0.597 / 0.604 | −0.066 / −0.059 |
| self-training, strict pool (no test cells/area), w 0.3 | +0.009 [−0.003, +0.018] | 0.575 | −0.088 [−0.160, −0.026] |
| self-training, test area's unlabelled frames too | – | 0.645 | −0.017 [−0.054, +0.022] |

- **Regional normalisation fails.** The areas genuinely differ in road quality
  (mean label 1.4–2.7), so subtracting a regional feature mean removes real signal
  together with the camera/scene offset; the regional offsets *grow*.
- **Self-training does not generalise.** About 700 confident, neighbour-consistent
  pseudo-labels per fold barely move spatial CV and hurt a new region. Pseudo-labels
  repeat the model's own regional bias. Using the new region's own frames
  (transductive) also fails to help, and Budapest gets slightly worse in every
  variant.
- **Verdict:** no candidate; the champion stays. Regional generalisation needs
  labels from the region (incl. excellent Budapest roads), not more of the model's
  own guesses.

## Where the model is unsure: novelty and geography (2026-11-26)

Can we tell in advance where predictions are unreliable?

- **Feature-space novelty** (T-33, `ml/novelty.py`): distance to the nearest
  labelled frames in the SVR's feature space. AUC for "class wrong" only 0.56–0.60
  (spatial) / 0.53–0.62 (region left out); flat over deciles 2–9; adds nothing over
  the cut-point margin. **Not used.**
- **Geography** (T-41, `ml/geo_reliability.py`): distance to and density of labelled
  frames, class coverage nearby. AUC 0.48–0.68, worse than the existing confidence
  (0.66 / 0.77); adding it lowers held-out AUC. Spatial CV only probes 0.1–1.25 km,
  so a distance curve cannot be fitted. **Not used as a factor.**
- **Product rule instead (T-44):** a segment with no human label within 3 km is
  capped at "medium" confidence (`unlabelled_area` in `segment_aggregation.json`,
  reason `unlabelled_area`). An honesty rule, not a fitted factor.

## OSM `smoothness` / `surface` tags (T-52, 2026-11-26)

Could OpenStreetMap's crowd-sourced `smoothness=` and `surface=` tags serve as free
labels (e.g. for Budapest) or as model context? `ml/osm_tags.py`, offline: cached
Overpass tiles (101 k highway ways), frames snapped to the nearest heading-compatible
way within 20 m (the segment builder's rule).

- **Coverage.** `smoothness` is on 12.6% of ways: 13% of labelled frames (85% in
  Budapest, 0% around Tapolca and Törökbálint), 16% of today's new frames.
  `surface` is on 90% of labelled frames — and almost all of it is `asphalt`
  (1705 of 1903; the rest untagged). No labelled or new frame is on `sett`,
  `cobblestone` or `paving_stones`.
- **Agreement with the human label is weak** (252 tagged frames on 47 ways):
  Spearman 0.48, QWK 0.42, exact 60%; the model on the same frames reaches QWK 0.66.
  In Budapest alone: OSM QWK 0.36 / bad-road AUC 0.71 vs the model's 0.50 / 0.83.
  OSM never says worse than `intermediate` on these roads, so it cannot mark Rossz,
  and one tag covers a whole way (often kilometres) while the road changes every
  ~100 m.
- **Surface does not explain T-43.** All six urban over-rating frames lie on ways
  tagged `asphalt` (two of them `good` / `excellent`): the setts and markings the
  model reacts to are crossings and tram areas inside an asphalt way, invisible to
  OSM tags.
- **As features** (champion score + surface one-hot + smoothness → ridge stack,
  same harness as Era 9): QWK 0.772 / MAE 0.414 / AUC
  0.924, ΔQWK −0.002 [−0.017, +0.016] — no gain; in Budapest it is worse (QWK
  0.40 → 0.25, AUC 0.78 → 0.63).

**Decision:** OSM tags are **not** used as labels, features or a validation set: too
sparse outside Budapest, too coarse (per way), mostly "asphalt", and less accurate
than the model where they exist. An "OSM says …" line on the segment card is not
worth the confusion of a second, weaker opinion. Budapest still needs human labels.

## Era 11 — how many and which new labels lift the model (2026-11-26)

Simulation on the cached DINO features (no images), champion head, official spatial
protocol throughout. Code: `ml/learning_curve.py` (outputs `ml/cache/learning_curve_*.json`).

**Recommendation for the owner:** label new streets, not more frames on the same
streets. Label **~1000 frames, at most one every 50–100 m, on roads that have no
labels yet** (all areas, Budapest included). Expect about **+0.02 to +0.04 QWK**.
About +0.025 is the smallest gain the promotion gate can confirm. 500 such labels
give about +0.015 to +0.02, which is probably too small to confirm. For Budapest,
label the streets you want rated: the gain stays within a few hundred metres.

| 1. Learning curve (share of training labels) | 25 % | 50 % | 75 % | 100 % |
|---|---|---|---|---|
| whole 1 km cells removed (= fewer streets), QWK | 0.668 | 0.727 | 0.772 | 0.774 |
| single frames removed (same streets, sparser), QWK | 0.756 | 0.769 | 0.779 | 0.774 |

- **Coverage drives the curve, not density.** Keeping every street but only a
  quarter of the frames costs −0.018 QWK. Keeping a quarter of the streets costs
  −0.106.
- **Fitted gain from more labels on new streets:** the power-law fit gives +250 →
  +0.008, +500 → +0.015, +1000 → +0.025 QWK. The log-linear fit gives +0.011,
  +0.021, +0.037. For MAE (+1000): −0.04 to −0.06. For AUC (+1000): +0.008 to +0.013.
- **This is an optimistic upper bound.** The last step (75 → 100 %) added only
  +0.002, and the seed-bootstrap intervals (±0.001–0.01) ignore that the curve
  stops at 4 areas.

**2. Budapest.** Train on the other three areas plus k Budapest labels. Test on a
held-out Budapest cell, with no added label within 200 m of a test frame. QWK is
measured on Budapest's 229 frames, mean over 5 seeds.

| Budapest labels added | 0 | 25 | 50 | 100 | ~170 (all) |
|---|---|---|---|---|---|
| test = 500 m cell, QWK | 0.23 | 0.23 | 0.25 | 0.26 | **0.36** |
| test = 500 m cell, MAE | 0.48 | 0.44 | 0.44 | 0.44 | 0.43 |
| test = 1 km cell (other district), QWK | 0.23 | 0.19 | 0.11 | 0.17 | 0.20 |

- **The gain is local.** Labels from the same neighbourhood help (+0.14 QWK with
  ~170 labels). Labels from the other district help nothing.
- **Official CV overstates Budapest.** Its Budapest QWK of 0.40–0.42 comes from
  ~21 labelled frames just across a cell edge. With a 200 m buffer, the same split
  gives 0.20.
- Budapest has only 4 cells of 1 km, and 2 of them hold 212 of the 229 frames, so
  these Budapest numbers are noisy.

**3. Which frames to label.** Start from half the training cells (QWK 0.729). Add
frames from the other half using the label-queue strategies. All strategies draw
from the same pool, thinned to 50 m (~130 candidates per fold). 8 seeds.

| Added labels | random | diverse | uncertain | mixed | random, consecutive frames |
|---|---|---|---|---|---|
| 50 | 0.761 | 0.762 | 0.758 | 0.764 | 0.756 |
| 100 | 0.775 | 0.771 | 0.774 | 0.775 | 0.772 |
| ~130 (all thinned) | 0.778 | 0.780 | 0.780 | 0.779 | **0.764** (0/8 seeds better) |

- **~130 spread-out frames from new cells are worth all ~810 frames there.** They
  reach 0.778, versus 0.774 when every frame is used.
- **The queue strategy barely matters:** every strategy is within ±0.004 of random,
  well within the noise. Keep `mixed`.
- **What matters** is new streets and the 50 m near-duplicate rule, which the queue
  already enforces.
- Caveat: the candidate pool is small and comes from areas already labelled, so an
  "uncertain" advantage on a large, truly new pool cannot be ruled out.

## Era 12 — Pairwise "which road is worse?" judgments (pilot, T-53, 2026-11-26)

> **TL;DR:** Fable judges compared 117 blind pairs of labelled frames. On the
> 87 pairs where the human grades differ, they picked the human's worse road
> **88.5 %** of the time (95 % CI 80–94 %), and **95 %** on the three quarters
> they rated high or medium confidence. That is far better than the order
> implied by absolute VLM grades (65.5 %, because a third come out tied), and
> **exactly as good as the champion model on the same pairs (88.5 %)**, with
> different mistakes. Good enough for ranking labels from confident pairs
> outside Budapest; not a replacement for human grades.

**Setup.** `ml/pairwise_pilot.py make` sampled pairs from the 1903 labelled
frames (`ml/cache/dataset_v2.csv`, 1 = best). It kept usable road frames
only, stratified by human |Δ| (30 / 45 / 30 / 12 pairs for Δ = 0 / 1 / 2 / 3),
half within one region and half across, at least 300 m apart (neighbouring
frames are often the same panorama), each frame used once, A/B order random.
Frames were hard-linked under blind names (`data/vlm/pairwise/run1/`,
gitignored); 12 fresh Fable subagents judged ≤ 10 pairs each, two at a time,
seeing only their own pairs. Prompt: the pilot rubric as context plus "which
pavement is in worse condition, A or B, or equal?" and a confidence. The
judges returned JSON in their reply; their own file writes did not reach
disk. `ml/pairwise_pilot.py score` compares against the human order, the
absolute VLM grades of Era 9 (`vlm_attributes.csv` → `rqi_guess`) and the
champion's out-of-fold scores (`oof_spatial_champion.csv`).

| order source (pairs with human Δ ≥ 1, n = 87) | correct | notes |
|---|---|---|
| **VLM pairwise** | **88.5 %** [80.1, 93.6] | always decides; Δ1 84 %, Δ2 90 %, Δ3 100 % |
| VLM pairwise, high + medium confidence (65 pairs) | **95.4 %** | high 25/25, medium 92.5 %, low 68 % |
| VLM absolute grades (Era 9) | 65.5 % [55, 75] | 34.5 % ties, **0** reversed; coin-flipped ties → ~83 % |
| champion model (OOF score) | 88.5 % [80.1, 93.6] | Δ1 84 %, Δ2 90 %, Δ3 100 % |

- **Different errors:** both right on 70 pairs, VLM only 7, model only 7,
  both wrong 3. A combination could reach ~96 % on these pairs.
- **Region:** within-region 90.7 % vs cross-region 86.4 % (model 86 / 91 %).
  Pairs with a Budapest frame: VLM **67 %** (n = 18), model 78 %. Five of the
  ten VLM errors involve Budapest.
- **Ties:** on equal-grade pairs the judges said "equal" only 10 % of the
  time (prompt allowed it only when no difference was visible). Pairwise data
  therefore carries no tie information; treat Δ = 0 pairs as noise.
- 7 of the 10 errors were low-confidence calls, 8 of 10 had Δ = 1.

**Verdict.** Reliable enough to *generate ranking labels* if filtered:
keep only high/medium-confidence judgments (≈ 95 % agreement on ~75 % of
pairs), avoid Budapest until it has more human labels, and use the pairs as
an extra ranking loss next to human grades, never instead of them. Because
the VLM is not better than the champion on average but errs differently,
the most useful pairs are the ones where it **disagrees** with the model;
those go to the owner first. The same "which is worse?" format suits the
planned swipe game for faster human labelling. Pilot size is small
(87 decisive pairs); confirm on ~300 pairs before training on them.

## Era 13 — Ranking-augmented head with VLM pair labels (T-62, 2026-11-26)

Do VLM "which road is worse?" judgments improve the head as an extra ranking
term? (`ml/rank_head.py`.) Model: champion features, Nyström-RBF ridge on the human
labels **+ λ × logistic pairwise loss** on score differences. Two bases: plain
kernel ridge, and the champion SVR + a ridge correction shaped by the pairs
(`--svr-base`). λ ∈ {0, 0.3, 1, 3}, also chosen nested. Evaluated on human labels
only, official spatial CV + leave-one-area-out (LORO); pairs with a frame in a test
cell / the test area are dropped. Paired vs the champion SVR and vs λ = 0 (the
same model without pairs).

| Pairs | base | spatial ΔQWK vs champion (best λ / nested) | LORO ΔQWK vs champion (best λ / nested) | effect of more λ |
|---|---|---|---|---|
| 114 pilot pairs (labelled frames, sanity) | SVR | +0.014 / +0.014 (= λ 0 control) | +0.005 / +0.005 | none (±0.01 vs λ 0) |
| 171 unsure pairs (QA, unlabelled, non-Budapest) | SVR | +0.005 / +0.014 (= λ 0 control) | −0.013 / −0.021 | worse: λ 3 → −0.024 / −0.062 |
| 171 unsure pairs | kernel ridge | −0.018 / −0.011 | −0.039 / −0.080 | worse |

- **No gain.** On the SVR base the pairs move nothing beyond the λ = 0 control
  (spatial ±0.01), and more weight hurts monotonically. Nested λ picks ≈ 0.
- The pilot's apparent LORO gain on the kernel-ridge base (+0.07–0.09 vs λ 0) only
  closed that base's own gap to the SVR (−0.049). With the SVR as base it vanished.
  That is the sanity check working as intended.
- The unsure pairs are hard by construction: both frames sit within 0.25 of a cut
  and the champion orders them 56/44. Judge accuracy there is unknown and position
  bias is visible ("B is worse" 58%). About 170 noisy orderings carry less
  information than the 1,903 human grades they compete with.
- **Verdict:** no candidate; the champion stays. Pair judgments are better spent as
  a *label-queue filter* (which unsure frames the human should grade first) than
  as a training signal.

## Era 14 — The YOLO defect model measured on the owner's polygons (T-67, 2026-11-26)

The defect polygons on the detail card come from the owner-trained
`data/models/yolov8m-seg-best-20260105.pt` (9 classes, trained on Colab
2026-01-05 18:21; 364 train / 78 val frames). Ground truth = `training_data.annotations`:
**400 frames, 1,341 polygons** (plus 884 "ignore" regions). Per class (frames /
polygons): degradation 226/288, alligator_crack 139/179, patch 120/198, shadow
118/170, trans_crack 99/115, pothole 72/130, marking 63/189, manhole 40/50,
long_crack 20/22. Every annotation was made 2026-01-03…05, so most frames are
the model's own training data. The only clean held-out set is the **50 frames
edited after the training run** (236 polygons). `ml/yolo_eval.py`, ultralytics
validator, conf 0.001.

| class | held-out n | box P / R | box mAP50 | mask mAP50 | in-sample mask mAP50 |
|---|---|---|---|---|---|
| trans_crack | 20 | 0.58 / 0.35 | 0.35 | 0.44 | 0.87 |
| alligator_crack | 24 | 0.67 / 0.21 | 0.20 | 0.15 | 0.76 |
| pothole | 12 | 0.57 / 0.17 | 0.21 | 0.23 | 0.87 |
| patch | 23 | 0.42 / 0.13 | 0.15 | 0.12 | 0.87 |
| degradation | 37 | 0.70 / 0.39 | 0.46 | 0.21 | 0.84 |
| shadow | 29 | 0.53 / 0.45 | 0.50 | 0.50 | 0.90 |
| manhole | 4 | 0.84 / 0.50 | 0.56 | 0.56 | 0.94 |
| marking | 84 | 0.39 / 0.02 | 0.19 | 0.15 | 0.61 |
| long_crack | 3 | – / 0.00 | 0.00 | 0.00 | 0.65 |
| **all** | 236 | 0.63 / 0.25 | **0.29** | **0.26** | 0.85 |

- **Heavily overfit.** In-sample mask mAP50 is 0.85, held-out 0.26 (the
  checkpoint's own Colab val: 0.38). It memorised 364 frames.
- **The failure is missing defects, not mislabelling them.** On held-out frames
  most true polygons get no detection (recall 0.25). Damage classes are rarely
  confused with each other. Lane markings are almost never detected (2/84), so
  the "marking" class does not stop marking → crack false positives (seen in
  Era 8). False positives on clean road come mostly from shadow (10) and
  degradation/patch (9).
- The held-out set is small (3–37 polygons per damage class), so per-class
  numbers are rough; the in-sample/held-out gap is not.
- YOLO adds nothing to the RQI score (Era 8); its value is the explanatory
  polygons on the card.

**Plan (if defect marking matters):**
1. **Retrain, yes, but data first.** Target ≥ 300 polygons and ≥ 150 frames per
   kept class (today 22–288 polygons): about 1,200–1,500 annotated frames (~4×
   today). Spread them over many places, incl. Budapest, plus ~200 hard-negative
   frames (good roads with lane markings, crosswalks, shadows, manholes) and
   their "ignore"/background areas.
2. **Fewer classes:** merge long_crack + trans_crack → **crack**; keep
   alligator_crack, pothole, patch, degradation; keep manhole and shadow as
   distractors; **drop marking as a class** and use hard negatives instead.
   That leaves 5 damage + 2 distractor classes.
3. **Smaller model + honest split:** yolov8s-seg (11 M params instead of 27 M),
   strong augmentation, and a held-out split by 1 km cell or area (like the RQI
   gate), never random frames. Gate on held-out mask mAP50 per class.
4. **GPU:** the existing Colab export (`backend/app/services/training/colab_provider.py`) is
   enough. yolov8s-seg on ~1.5 k frames × 100 epochs is about 1–1.5 h on a
   Colab T4 (half a day on the M1 MPS). No GPU purchase needed.
5. Until then, show YOLO polygons only at conf ≥ 0.5 and label them on the card
   as indicative.

## Era 15 — Codex (gpt-6.1-sol) as an image labeller (T-89, 2026-11-26)

**Question.** Can Codex label frames well enough to fill the Budapest label gap
(2 % of Budapest frames labelled)?

**Setup.** The T-4 pilot exactly: 200 blind frames + 12 expert anchors, old 1–4
severity scale, same rubric; frames attached to `codex exec` in batches of 20
(read-only, empty workspace, no access to the key). Then 239 of the 332 other
owner-labelled Budapest frames the same way (stopped early, result settled).
Model = spatial-CV out-of-fold prediction (honest). Paired cell-free bootstrap.

| Set | Codex QWK | Model QWK | ΔQWK (95 % CI) | Codex exact / bad-acc |
|---|---|---|---|---|
| Pilot, 200 frames, 4 areas | 0.749 | 0.835 | −0.086 [−0.160, −0.018] | 60.5 % / 80.0 % |
| Budapest, 239 frames | 0.260 | 0.623 | −0.362 [−0.488, −0.234] | 53.1 % / 61.5 % |

- Best AI labeller so far (Fable 0.631, Opus 0.715 on the same 200), but clearly
  below the model. Codex + model averages are no better than the model (±0.00 at
  1/3 weight; worse at 1/2, and sensitive to the rounding direction).
- The early "Codex beats the model in Budapest" signal (22 frames: 0.58 vs 0.16)
  was noise. On 239 Budapest frames Codex calls roads the owner rates Kiváló/Jó
  "Közepes" (bias +0.23; 15 of 30 owner-Kiváló → Közepes): it reads urban wear,
  patches and markings as damage, unlike the owner. High-confidence answers are
  no better (QWK 0.23 on 135 frames).
- **Decision:** no Codex labels for training or on the map. Codex stays on code
  work (tickets, reviews). The lever is still the owner's labels in new areas.
  Upload cost: ~35 MB of images.

## Era 16 — External training data (StreetSurfaceVis) and the Budapest errors (T-58, T-43, 2026-11-26)

**Questions.** Does a public labelled dataset make the model more reliable on unseen
areas, especially Budapest, without new owner labels? And where exactly does the
model go wrong in Budapest?

**Data.** StreetSurfaceVis v1.0 (SurfaceAI, HTW Berlin, CC BY-SA 4.0; licence notes in
[IMAGERY_SOURCES.md](IMAGERY_SOURCES.md)): 9,122 Mapillary images from Germany with
surface type and a quality label for the road just ahead, in OSM smoothness words.
Only `s_256.zip` (99 MB, 256 px wide) fits the 500 MB download cap. Two of its files are
empty, so 9,120 images are used. The words map to our levels by key through
`ml/rqi_scale.py`: excellent → Kiváló, good → Jó, intermediate → Közepes, bad → Rossz,
very_bad → Nagyon rossz. very_bad occurs only on unpaved roads. Features come from the
champion extractor, unchanged (dinov2-small, CLS + patch mean of the full frame).

**Low resolution is not the problem.** The champion retrained and tested on our own
frames shrunk to 256 px scores QWK 0.776 (full size: 0.774). A full-size head scoring
256 px frames scores 0.777.

**Protocol** (`ml/external_data.py`): the official spatial CV (1 km cells, nested
cut-points), leave-one-area-out (LORO), and the Budapest bounding box held out (361
frames: VII–VIII. plus 132 frames of the M1/M7 at Budaörs). External rows join every
training fit and are never scored. Cut-points are always tuned on our labels.
Comparisons are paired cell bootstraps against the champion on identical folds. The
harness reproduces the gate exactly (0.774 / 0.405 / 0.934).

| Variant (external rows, weight) | spatial QWK / MAE / AUC | spatial ΔQWK [95 % CI] | LORO QWK | LORO ΔQWK | Budapest box held out QWK | ΔQWK |
|---|---|---|---|---|---|---|
| champion | 0.774 / 0.405 / 0.934 | – | 0.663 | – | 0.569 | – |
| asphalt + concrete, 0.25 | 0.770 / 0.426 / 0.941 | −0.004 [−0.033, +0.019] | 0.713 | **+0.050 [+0.004, +0.115]** | 0.485 | −0.084 [−0.146, +0.014] |
| **asphalt + concrete, 0.5** | 0.772 / 0.420 / 0.943 | −0.002 [−0.033, +0.025] | **0.716** | **+0.054 [+0.001, +0.123]** | 0.518 | −0.050 [−0.091, +0.086] |
| asphalt + concrete, 1.0 | 0.766 / 0.415 / 0.944 | −0.009 [−0.042, +0.026] | 0.705 | +0.042 [−0.019, +0.114] | 0.478 | −0.090 [−0.156, +0.057] |
| asphalt only, 0.5 | 0.776 / 0.412 / 0.942 | +0.001 [−0.029, +0.023] | 0.710 | +0.048 [−0.003, +0.112] | 0.472 | −0.097 [−0.161, +0.004] |
| all paved (+ setts, pavers), 0.25 | 0.775 / 0.414 / 0.941 | +0.001 [−0.030, +0.026] | 0.703 | +0.040 [−0.007, +0.103] | 0.434 | −0.134 [−0.219, +0.015] |
| all incl. unpaved + very_bad, 0.5 | 0.774 / 0.419 / 0.941 | −0.001 [−0.035, +0.027] | 0.688 | +0.025 [−0.032, +0.087] | 0.446 | −0.123 [−0.199, +0.084] |
| asphalt + concrete, 0.5, domain feature | 0.762 / 0.439 / 0.939 | −0.013 [−0.040, +0.008] | 0.709 | +0.046 [+0.004, +0.109] | 0.552 | −0.016 [−0.051, +0.064] |
| asphalt + concrete, 0.5, labels recalibrated | 0.784 / 0.395 / 0.934 | +0.010 [−0.009, +0.026] | 0.648 | −0.015 [−0.046, +0.027] | 0.576 | +0.007 [−0.014, +0.063] |
| German images only (no owner label in the head) | 0.688 / 0.508 / 0.896 | −0.086 [−0.157, −0.023] | 0.670 | +0.008 [−0.071, +0.092] | 0.383 | −0.186 [−0.256, +0.049] |

- **On streets near labelled ones (the official measure), nothing changes.** ΔQWK is
  between −0.013 and +0.010 for every variant. Bad-road AUC rises by about +0.008, but
  MAE gets worse (0.412–0.426, over the gate's 0.410) unless the labels are
  recalibrated.
- **In a new region the model gets clearly better.** With asphalt + concrete at weight
  0.25–0.5, LORO QWK goes 0.663 → 0.716, AUC 0.872 → 0.909 and MAE 0.491 → 0.438. In a
  region it has never seen, the model now recognises Rossz roads: recall 0.04 → 0.29.
  The gain comes from Székesfehérvár (0.41 → 0.64) and Tapolca (0.37 → 0.47). It grows
  with the distance to labelled streets: ΔQWK −0.002 with 1 km cells, **+0.031
  [+0.002, +0.069] with 3 km cells**, +0.054 with a whole area left out. The reason:
  the champion scores the German images almost flat (2.4–2.6 at every level). They
  sit far from our frames in feature space, so they only steer predictions where our
  own labels are far away.
- **Budapest does not improve; the model only gets more optimistic there.** With the
  Budapest box held out, QWK goes 0.569 → 0.518 and the bias goes −0.24 → −0.42 (the
  model rates roads better than the owner). Left-out Budapest (LORO) moves
  0.23 → 0.21, with bias −0.35 → −0.58, though AUC rises 0.76 → 0.79. German "good"
  urban asphalt resembles what the owner calls Közepes.
- **Surfaces:** asphalt + concrete is best. Adding setts and pavers, or unpaved roads,
  is worse on every protocol: German setts do not teach "setts are not damage".
- **Recalibrating the labels** onto our model's scale (per fold, training rows only)
  fixes bias and MAE (spatial 0.784 / 0.395, not significant). It also removes the
  new-region gain. The German labels help exactly where they disagree with our model's
  regional prior. A domain feature is no better than the plain variant.
- **Transfer:** a head trained only on German images, without a single owner label,
  matches the champion in a new region (0.670 vs 0.663, AUC 0.896 vs 0.872). The label
  meanings line up.
- **Nagyon rossz (level 1) stays out of reach.** In this dataset very_bad means unpaved
  roads only. With those rows added, 75 % of our 12 (mostly junk) Nagyon rossz frames
  score above the top cut-point (champion: 8 %), but they barely separate from Rossz
  (AUC 0.61). Twelve frames cannot tune a fifth cut-point.

**Budapest error analysis (T-43)** (`ml/scene_bias.py analyse`: the champion's spatial
out-of-fold predictions joined with the Era 9 VLM attributes; 9 frames viewed):

- **"Too optimistic in Budapest" is the motorway, not the city.** All the
  owner-Jó → predicted-Kiváló cases inside the city box are the 132 M1/M7 frames at
  Budaörs: aged asphalt with open and sealed cracks, 52 % rated better than the owner
  rates them. Across the whole dataset, 70 % of the 284 owner-Jó motorway frames are
  predicted Kiváló (bias −0.41).
- **The inner city (VII–VIII., 229 frames) is not too optimistic:** 25 % are rated
  worse than the owner, 13 % better. 44 % of owner-Jó frames come out Közepes: zebra
  crossings, lane arrows, bike symbols and markings read as wear. Some owner-Rossz tram
  junctions look smooth to the model.
- **Within one road type the model barely separates the classes.** QWK: motorway 0.30,
  urban main road 0.54, urban residential 0.26, rural lane 0.28, rural road 0.79. The
  headline 0.77 rests largely on road type (motorway ≈ Kiváló, rural lane ≈ Rossz),
  and road type is tied to area (Budapest 100 % urban main road, Törökbálint 84 %
  motorway).
- Frame-quality flags, blur, brightness and capture year carry no signal (bias within
  ±0.1 per quartile). YOLO damage is not stored for the Budapest frames.
- **Two cheap fixes, same protocol, neither helps.** A second view of the road just
  ahead (the StreetSurfaceVis crop) is neutral: spatial −0.002, LORO +0.005, Budapest
  box −0.019; on its own it is −0.046. Training weights that give every road type the
  same class mix reach spatial +0.013 [−0.006, +0.031] and LORO +0.006, but are
  significantly worse on the Budapest box: −0.161 [−0.244, −0.051].

**Decision.** No candidate and nothing promoted: no variant passes the promotion rule
(spatial ΔQWK CI > 0), and the plain variants also miss the MAE gate. The new-region
gain is real but sits at the edge of its CI, Budapest gets worse, and shipping a model
trained on CC BY-SA data is an owner decision (with T-57). `ml/evaluate_artifact.py`
refits on our labels only, so it cannot gate a model with external rows yet. Keep the
data (`data/external/streetsurfacevis/`) and the features
(`ml/cache/feats_ext_ssv_small.npz`). Re-test with the owner's new labels on new
streets, and before rating a new town, where it helped. For Budapest the lever stays
labels: owner-Jó city streets with crossings and markings, and motorway frames with
sealed cracks from more motorways. Era 9's VLM attributes on motorway frames only would
target the largest single error (tested in Era 17).

## Era 17 — VLM attributes on motorway frames only (T-98, 2026-11-26)

**Question.** The champion's largest single error is the sealed-crack motorway: the
owner says Jó, the model says Kiváló. Era 9's VLM attributes fix exactly those frames,
but need one VLM call per frame. If we call the VLM only on motorway/trunk frames, do
we keep the gain at a fraction of the cost?

**Setup** (`ml/motorway_vlm.py`). Data on disk only: the Era 9 attributes for the 1903
labelled frames (`ml/cache/vlm_attributes.csv`). The OSM road class comes from the
label queue's heading-aware segment snap: a read-only DB pass, no VLM call, available
for every frame. Of the labelled frames, **597 are motorway/trunk(_link): 585 on one
M1/M7 stretch at Törökbálint–Budaörs, plus 12 Székesfehérvár links.** The protocol is
the same as Era 16: official spatial 1 km cells, leave-one-area-out (LORO) and the
Budapest box held out, with nested cut-points and paired cell bootstraps against the
champion.

| Variant | spatial QWK / MAE / AUC | spatial ΔQWK [95 % CI] | LORO ΔQWK | Budapest box ΔQWK | motorway frames (spatial): QWK, exact, Jó → Kiváló |
|---|---|---|---|---|---|
| champion | 0.774 / 0.405 / 0.934 | – | (0.663) | (0.569) | 0.354, 58 %, **63 %** |
| stack everywhere (Era 9, reference) | 0.805 / 0.344 / 0.940 | **+0.031 [+0.006, +0.056]** | +0.033 [−0.016, +0.098] | +0.015 [−0.154, +0.077] | 0.478, 66 %, 41 % |
| stack, attributes on motorway only | 0.778 / 0.394 / 0.933 | +0.004 [−0.009, +0.015] | **−0.117 [−0.160, −0.078]** | **−0.138 [−0.238, −0.021]** | 0.427, 59 %, 53 % |
| same, 6 defect grades only | 0.777 / 0.392 / 0.933 | +0.002 [−0.017, +0.019] | **−0.054 [−0.095, −0.023]** | −0.072 [−0.105, +0.025] | 0.419, 59 %, 52 % |
| champion score + correction fitted on motorway rows only | 0.796 / 0.352 / **0.929** | **+0.022 [+0.002, +0.043]** | **−0.049 [−0.101, −0.006]** | −0.121 [−0.161, +0.103] | 0.456, 69 %, 38 % |
| same scores, the champion's own cut-points | 0.780 / 0.393 / 0.929 | +0.006 [−0.007, +0.022] | −0.001 [−0.004, +0.000] | −0.016 [−0.026, +0.075] | 0.341, 63 %, 62 % |

- **The Era 9 reference reproduces exactly** (0.805, +0.031). Out of area, its gain is
  on the other road types (LORO, non-motorway frames +0.107 [+0.051, +0.180]), not on
  motorways (−0.082, n.s.).
- **Attributes on motorway frames only do not carry the gain.** Inside the known areas
  the motorway frames improve (QWK 0.35 → 0.43–0.46, Jó → Kiváló 63 % → 38–53 %), but
  the overall gain is small. The variant that keeps the champion score and corrects
  only motorway rows is the best: +0.022 [+0.002, +0.043], MAE 0.352. It still **fails
  the gate on bad-road AUC** (0.929 < 0.931).
- **Its gain comes from re-tuning the shared cut-points.** Cut with the champion's own
  cut-points, the same scores give +0.006 (n.s.) and the motorway Jó → Kiváló rate
  stays at 62 %. The re-tuned cut-points help motorway frames in known areas but move
  every other frame. In a new region, non-motorway frames lose 0.10 QWK (LORO), and
  inner-city Budapest loses 0.08 when the box is held out. Their scores are unchanged:
  the loss is the cut-points alone.
- **It cannot be checked out of area.** The motorway labels come from one stretch, so
  with Törökbálint left out there are 12 motorway training frames and nothing to learn
  from. Every motorway-specific fit is validated on its own road only. The stacked
  variants learn motorway weights from that one stretch and collapse elsewhere (LORO
  −0.117).

**Rollout cost** (`ml/motorway_vlm.py cost`, DB of 2026-11-26): 6,243 usable
motorway/trunk frames (5,660 unlabelled), of which 2,429 are predicted Kiváló today,
on 581 segments / 112 km. At ~1.3 k tokens per call (Era 9) that is ~8 M tokens for
every frame, ~3 M for the predicted-Kiváló ones, or ~1,200 calls at two frames per
segment.

**Decision.** No candidate; the champion stays. The best variant reaches ΔQWK CI > 0
but fails the gate on AUC (0.929), and its gain is a cut-point shift that hurts
non-motorway frames in new regions and inner-city Budapest. Motorway-specific modelling
needs motorway labels from more than one stretch first: M0, M1 west, M7, M5 and trunk
roads, owner-Jó frames with sealed cracks and owner-Kiváló fresh surfaces. The
"Gyenge pontok" queue's `motorway_top` rule already targets them. Re-run
`ml/motorway_vlm.py eval` after ~100–200 such labels from other motorways, with LORO
as the deciding check.

## Era 18 — Are score outliers bad photos? Codex frame audit (T-101, 2026-11-26)

**Question.** Within a 200 m segment, some frames score a whole level away from the
segment median. Are those frames ones whose road surface cannot be judged (blocked view,
glare, blur, not a street), so that filtering them would steady the map?

**Setup.** 19,564 usable scored frames snapped to measured segments with ≥ 4 frames;
3,627 (18.5 %) sit ≥ 1 level from their segment median. Blind sample: 120 such
outliers + 80 controls (< 0.3 from the median), shuffled, 20 per `codex exec` call
(gpt-6.1-sol, read-only, images attached; ~12 MB upload, ~270k tokens). Codex marks
`usable_for_rqi` with a reason; it never sees scores or groups.

**Result.** Codex rejects 6 of 120 outliers (5.0 %) and 2 of 80 controls (2.5 %):
Fisher OR 2.05, p = 0.48. Reasons are plausible (motion blur, glare, camera on a
sidewalk, side-facing farm access). The existing frame-quality flags already remove
almost all unusable photos; within-segment outliers are real disagreement (patchy
road or model noise), not bad frames.

**Decision.** No extra Codex audit step. Segment stability comes from the median over
several frames and from more labels, not from more photo filtering.

## Era 19 — Do vehicles in the frame bias the score? (T-113, 2026-12-02)

**Question.** Owner: oncoming or leading traffic hides lanes; should such frames
count less? `ml/occlusion.py` runs the local COCO detector (yolo12s, conf 0.35, car /
motorcycle / bus / truck) over all 21,026 scored frames. It measures the share of the
road region (lower half, 10–90 % width) covered by vehicle boxes.

**First pass misled.** The most "occluded" frames were the **camera car's own roof
or bonnet**: user photospheres and some new Google panoramas. A wide box touching
the bottom edge across the centre is now counted separately (`own_car`).

**Result.** Each frame's score was compared with the median of its neighbours: other
usable frames within 40 m, camera within 45° mod 180. 17,403 frames had at least
3 neighbours.

| Traffic cover of the road region | Frames | Mean dev | Mean \|dev\| |
|---|---|---|---|
| 0 | 83.0 % | −0.009 | 0.151 |
| (0, 0.10] | 9.8 % | −0.008 | 0.150 |
| (0.10, 0.25] | 5.5 % | +0.008 | 0.145 |
| (0.25, 0.50] | 1.6 % | −0.001 | 0.161 |
| > 0.50 | 0.1 % | +0.071 | 0.114 |

Own car in view (> 10 %): 1.4 % of frames, mean |dev| 0.133 against 0.151.

The heavily covered frames are mostly parked cars in Budapest streets
(contact sheet: `ml/cache/occlusion_sheet.jpg`).

**Decision.** No occlusion filter and no down-weighting. Covered frames do not
disagree with their neighbours more than clear ones, and they are rare. The segment
median already absorbs them. The CSV (`ml/cache/occlusion.csv`) stays available as
a feature if a later model wants it.

## Era 20 — Claude as a blind labeller (T-125, 2026-12-02)

**Question.** Owner: "why should I label? you or Codex can." A Claude subagent
(Opus 5.5) rated 92 owner-labelled frames blind, stratified 44 Budapest / 48
elsewhere and over classes 2–5. It saw only the TrainingGuide scale and contact
sheets: no labels, no model scores. Half steps were allowed.

| Subset | n | QWK vs owner | MAE | Same class |
|---|---|---|---|---|
| All | 92 | 0.371 | 0.74 | 39 % |
| Budapest | 44 | −0.076 | 0.89 | 34 % |
| Elsewhere | 48 | 0.678 | 0.60 | 44 % |

The AI compresses everything into 3.5–4.5: of the owner's 5s, 17 of 24 got 4, and
the owner's 2s spread over 2–4. The live model reaches spatial-CV QWK 0.774
(Budapest 0.62), so the AI is far worse, and in Budapest no better than chance.
This matches Codex in Era 15 (Budapest QWK 0.26).

**Decision.** AI labels do not replace the owner's labels and must not enter
training. On the Károly körút frames the AI said 4.0 on average, agreeing with
the owner's impression. With this compression, though, that is no evidence.

## Era 21 — AI labellers with anchored references (T-131, 2026-12-03)

**Question.** Owner: can Claude/Codex label if they get helpers? Era 15 and 20
failed on absolute grades (Budapest: Codex 0.26, Claude −0.08). New helpers:
the camera-lane crop only, four owner-graded reference frames per target (one per
level, nearest scenes in DINO space, > 300 m away), and the owner's rules (rate
the camera's lane; markings, sealed cracks and neat patches are not damage).
97 owner-labelled Budapest frames (22 Rossz, 36 Közepes, 36 Jó, 3 Kiváló), blind.
Model = champion recipe, nested spatial-CV out-of-fold. Code: `ml/ai_label_pilot/`.

| Labeller | QWK vs owner | exact | MAE | bias | ΔQWK vs model (95 % CI) |
|---|---|---|---|---|---|
| model (OOF) | 0.606 | 61 % | 0.40 | −0.03 | – |
| Codex gpt-6.2-sol | 0.625 | 58 % | 0.44 | +0.24 | +0.018 [−0.10, +0.14] |
| Codex gpt-6.2-astra | 0.596 | 56 % | 0.46 | +0.24 | −0.013 [−0.14, +0.11] |
| Claude (Opus 5.5) | 0.542 | 57 % | 0.45 | +0.12 | −0.067 [−0.20, +0.07] |

Half steps rounded down (toward worse); rounding up is clearly worse (Sol 0.587,
Claude 0.430). The rule was chosen after seeing both, so treat the numbers as
slightly optimistic.

- **Anchors work:** in Budapest the AI moved from chance to the model's level.
- **Too lenient by one step:** Sol called 17 of 36 owner-Közepes frames Jó and 11 of
  22 Rossz Közepes. The prompt's "patches are not damage" probably over-corrected
  Era 15's harshness.
- **Agreement is not a safe filter:** when Sol and the model agree (57 %), the
  shared grade matches the owner 69 % of the time.
- AI mean (3 labellers) 0.584, AI + model average 0.534: no gain from averaging.

**Decision.** Not labels yet. Next: calibrate the AI's offset on a second
owner-labelled set and test on a third; use the AI as a second opinion that puts
model–AI disagreements first in the owner's queue.

**Round 2 (same day): owner's level definitions + machine helpers.** 92 NEW
owner-labelled Budapest frames (13 Rossz, 38 Közepes, 38 Jó, 3 Kiváló), two sheet
variants: plain (round-1 layout, owner's wording of the five levels) and help
(+ CLAHE lane with the T-132-resolved YOLO defect outlines and lane coverage %,
+ a top-down warp of the camera lane). `make2.py`, `score2.py`, `prompt_help.md`.

| Labeller | plain QWK | help QWK | plain bias |
|---|---|---|---|
| model (OOF) | 0.545 | – | −0.07 |
| Codex gpt-6.2-sol | **0.559** | 0.377 | +0.12 |
| Codex gpt-6.2-astra | 0.496 | 0.440 | +0.27 |
| Claude (Opus 5.5) | 0.464 | 0.362 | +0.08 |

- **The helpers hurt** every labeller (Sol −0.18). The YOLO overlay misses most
  defects and outlines clean asphalt (held-out recall 0.25); the AIs trust it.
- **The owner's wording halved the leniency** (Sol bias +0.24 → +0.12, Claude
  +0.12 → +0.08) but did not raise agreement: Sol is again at the model's level
  (ΔQWK +0.012 [−0.16, +0.19]).
- Sol + model averages are no better (0.555). When they disagree (44 of 92),
  the model is right on 19 and Sol on 23: each is a coin flip there. When they
  agree (48), the shared grade matches the owner 69 % (QWK 0.73).

**Decision.** AI grades stay out of training. Useful role: a second opinion for
triage, putting model–AI disagreements first in the owner's queue (that is
where half the model's errors are). No machine overlays in AI prompts until the
defect model is retrained.

## Era 22 — YOLO retrained on flattened (non-overlapping) labels (T-132, 2026-12-03)

**Question.** The owner's polygons overlap on 42 % of frames (degradation drawn
around potholes/patches). Does training on one-class-per-pixel labels give a
better defect model? `ml/yolo_flat_retrain.py` flattens the labels (priority
manhole > marking > shadow > pothole > alligator > trans > long > patch >
degradation; rings split into hole-free pieces). Same split as Era 14:
298 train / 52 val / 50 held-out test (edited after the production checkpoint,
so no model saw them). Two yolov8m-seg runs with the same recipe (80 epochs,
patience 20, imgsz 640, batch 16, seed 42): **raw** labels vs **flat** labels.
Trained on Colab Pro (L4; no T4 was free), ~10 s/epoch; evaluated locally.

| model | mask mAP50, GT raw | mask mAP50, GT flat | damage px P / R / F1 (conf 0.3) | same at conf 0.5 |
|---|---|---|---|---|
| production (2026-01-05) | 0.262 | 0.131 | **0.76** / 0.44 / **0.56** | **0.78** / 0.39 / **0.52** |
| retrained, raw labels | **0.300** | **0.180** | 0.57 / **0.52** / 0.54 | 0.59 / **0.45** / 0.51 |
| retrained, flat labels | 0.100 | 0.116 | 0.56 / 0.08 / 0.15 | 0.38 / 0.02 / 0.05 |

Pixel metrics are against the flat GT (what the overlay and damage % use);
"damage" = long/trans/alligator crack, pothole, patch, degradation.
Per-class pixel IoU at conf 0.3, production → raw-retrained: pothole 0.10 → 0.26,
shadow 0.12 → 0.40, marking 0.04 → 0.17, alligator 0.24 → 0.28, trans 0.34 →
0.32, degradation 0.30 → 0.30, patch 0.10 → 0.08, long_crack 0 → 0.

- **Flat labels hurt.** The flat run peaked at epoch 17 and early-stopped at 49;
  its masks are weak and low-confidence (damage recall 0.08). Splitting
  degradation rings into hole-free pieces makes many small, odd-shaped
  instances that YOLO cannot learn from 298 frames. The overlap fix belongs in
  the app's drawing step (T-132, 938bbd5), not in the training labels.
- **Raw retrain ≈ production.** Better instance mAP (+0.04) and recall, much
  better on potholes, shadows and markings, but more false damage pixels
  (precision 0.57 vs 0.76); damage F1 is a tie. Not a clear upgrade for the
  card, where false damage is the visible error.
- Era 14 stands: the limit is data (298 frames, 3–37 held-out polygons per
  damage class), not the label format or the checkpoint.
- **Trap found:** the first Colab run symlinked `raw/images` → `flat/images`;
  ultralytics `resolve()`s dataset paths, so the "raw" run silently read
  `flat/labels` (identical losses per epoch). The notebook now copies the images.
  Check that two "different" runs have different loss curves.

**Decision.** Keep the production checkpoint (owner decides). Flat labels are
dropped for training. A raw retrain is worth it only with more data (Era 14
plan) or at a higher conf for the card. Weights:
`data/yolo_flat/runs/{raw,flat}/weights/best.pt`; metrics
`data/yolo_flat/eval.json`, `eval_pixels_conf{0.3,0.5}.json`.

## Era 23 — the Era 8 dinov2-base two-view candidate on today's labels (2026-12-04)

**Question.** Era 8's only "measurably better" recipe (dinov2-base CLS + patch-mean
at 224, plus block-8 token mean/std over the road half of the whole frame at
588×392; SVR C=1) was not promoted: the margin was the smallest the rule
allows, inference is ~11× slower, and Közepes recall dropped. Since then the
label set grew 1917 → 2512 (2498 trainable, 667 in Budapest), and Colab Pro is
available for heavy jobs. Does the candidate still win, and what would a
switch cost?

**Setup.** `ml/extract_candidate_base2view.py` computes both feature views
in one dinov2-base pass per frame. Its output is bit-identical to the Era 8
caches on overlapping frames, and the run took 7 min on the Mac for 2512
frames. `ml/remeasure_base2view.py` does the paired comparison against the
champion's recipe (dinov2-small cls+patch, the artifact's SVR) on the same
folds. It covers the official grid, the same 6 shifted grids as Era 8, the
areas, the frames labelled after Era 8 chose the recipe, and a 200 m
segment check. The candidate artifact was built with
`save_model_v2.py --recipe cls+patch+full_mid --backbone base` under a side
name and gated with `evaluate_artifact.py --reference-labels` (the
champion's training manifest). Everything ran in a private cache dir
(`RQI_ML_CACHE`), so the shared caches were not touched.

| (spatial CV, n = 2498, 128 cells) | champion | candidate | Δ (95% cell-bootstrap CI) |
|---|---|---|---|
| QWK | 0.769 | **0.785** | **+0.016 [+0.004, +0.029]** |
| MAE | 0.399 | **0.372** | **−0.026 [−0.049, −0.005]** |
| bad-road AUC | 0.910 | 0.916 | +0.006 [+0.000, +0.013] |
| recall Kiváló / Jó / Közepes / Rossz | 0.92 / 0.44 / 0.63 / 0.59 | 0.92 / 0.50 / 0.60 / 0.66 | |
| 6 shifted grids, ΔQWK | | | +0.009 … +0.033, mean **+0.019**, CI > 0 in **5/6** |
| Budapest (n = 667) QWK / AUC | 0.459 / 0.771 | 0.483 / 0.789 | QWK +0.025 [−0.035, +0.085] |
| labelled after Era 8 (n = 595, 438 Budapest) QWK | 0.413 | 0.445 | +0.032 [−0.030, +0.093] |
| 200 m segments (median score, 3 cuts, length-weighted) QWK / MAE | 0.803 / 0.348 | 0.819 / 0.309 | QWK +0.016 [−0.004, +0.044], MAE −0.039 [−0.086, −0.001] |
| Budapest segments QWK | 0.469 | 0.462 | flat |

Per area, the candidate is better or tied in all four regions: Törökbálint
+0.036 [+0.009, +0.139], Tapolca +0.029, Budapest +0.025, and
Székesfehérvár −0.008, which is noise. ΔMAE and ΔAUC are better on every
shifted grid.

- **Gate:** PASS, and "measurably better: YES" on the official grid. It
  is also confirmed on shifted grids (5/6, the rule asks for ≥ 4).
- **Stronger than in Era 8:** CI > 0 on 5/6 shifted grids (Era 8: 4/6),
  and the CI on the official grid clears 0 by more (+0.004 vs +0.001).
  The Közepes recall cost shrank from −0.11 to −0.03, while Jó (+0.06) and
  Rossz (+0.07) recall improved. The frames labelled after Era 8 are fresh
  data for the recipe choice, and they point the same way (+0.032, n.s.).
- **Still not a Budapest fix:** +0.025 per frame (n.s.), flat at segment
  level. The weak spot stays a data problem (Era 16).
- **Backend:** parity is exact (`check_backend_parity.py`: max feature
  diff 1.6e-7, score |Δ| 0.0000). The cost is 181 ms/frame on MPS at
  batch 1, against 17 ms for the champion.
- **Rescore cost (~20k frames).** On the Mac, ~60 min of MPS time
  (176–181 ms/frame); it can run in four 15-minute chunks. On a Colab L4,
  57 ms/frame (measured on 200 frames; JPEG decode and preprocessing are
  CPU-bound) is ~20 min, under 1.5 compute units. The catch is uploading the
  ~900 MB of frames (≈45 KB each), which is slow on the owner's link. So
  the Mac is the cheaper place for a one-off rescore. New frames cost
  ~0.18 s each in the backend. The artifact is 52 MB (champion 13 MB), and
  the backbone download is ~350 MB (champion ~90 MB).

**Decision.** Not promoted here. The owner decides. Candidate:
`ml/cache/retrain/era23-base2view/rqi_model_candidate_base2view.joblib`
(gitignored, with its feature caches and logs). Promoting it also needs:
`cp` it to `ml/cache/rqi_model.joblib` (with a dated backup), a full
rescore of the DB frames, and the shared caches refreshed to the base
features. Otherwise the next `make retrain` gate compares against the small
recipe.

**Promoted 2026-12-04** (owner: "Igen, élesítsd"). The artifact (sha 2f66464bd866)
is live in both checkouts' `ml/cache/rqi_model.joblib`. Parity is exact through
the live service. The shared caches gained `feats_v2_base.npz` /
`feats_hires_base_full.npz` (with `files`). `ml/retrain.py` now fits the live
champion's own recipe, and `segment_eval.py` / `build_model_card.py` read it as
well. The model card was rebuilt. 20 853 usable frames (id ≤ 21551) were
rescored in six chunks (~72 min MPS); 82.3 % kept their class. The map was
rebuilt with `build_segments.py --cached-only`: 296 of 2407 measured segments
changed level (141 up, 155 down, 46.6 km). On Budapest main roads (motorway,
trunk, primary, secondary; 260 km measured), Közepes or worse went from
37.8 → 44.1 km (14.5 → 16.9 %), and Rossz or worse from 1.9 → 1.4 km. Across
all segments: Kiváló 54 → 65 km, Jó 296 → 275 km, Közepes 65 → 77 km. The
segment cut-points (`segment_aggregation.json`, severity [1.577, 2.496, 3.052])
are **kept**. With the new model's spatial-OOF scores (200 m, median score, three
cut phases, length-weighted, paired cell bootstrap), re-tuning them inside the
folds is not better than the current cuts: QWK 0.821 vs 0.828 (Δ −0.007
[−0.039, +0.022]), MAE 0.321 vs 0.288 (Δ +0.033 [−0.017, +0.087]), exact 0.681
vs 0.714, bad-AUC 0.938 for both. The re-tuned cuts also over-call bad roads
(44.5 % of length called Közepes or worse vs 37.8 % true; current cuts 38.1 %).
The pooled re-tune [1.605, 2.574, 2.997] would move whole-map Közepes from
77 to 61 km (dry run, not applied). Rollback: restore `ml/cache/rqi_model.20261204-0025.bak.joblib`
and the DB dump `data/backups/smooth_route_20261204-0025_pre_era23_promote.dump`
(or rescore with the old artifact), then rebuild the segments.

## Era 24 — defect model pretrained on public road-damage data (RDD2022) (2026-12-04)

**Question.** Era 22 says the YOLO defect model is limited by data (298 training
frames). Does pretraining on a large public road-damage set, then fine-tuning on
our polygons, beat the production checkpoint?

**Data.** RDD2022 (CRDDC'2022, Arya et al. 2024, *Geoscience Data Journal*;
figshare `10.6084/m9.figshare.21431547`). The licence on figshare is
**CC BY 4.0**, so use is allowed with attribution, and we do not redistribute
the data. Only the 12.4 GB figshare zip still downloads; the per-country S3
links in the GitHub README return 403. It was downloaded inside Colab. We used
the ground-level countries: Czech, Norway, Japan, India, US and China
MotorBike. China Drone is aerial, so it was dropped. That gives 35,984 frames
(4 % held out for val) and 51,938 boxes. D00 → long_crack, D10 → trans_crack,
D20 → alligator_crack, D40 → pothole; every other RDD label is dropped. 14,136
frames keep no box and serve as background. Norway frames (3650×2044) were
resized to ≤ 1024 px.

**Recipe (a), not (b).** RDD has boxes only. Recipe (a): pretrain a 9-class
yolov8m **detector** on RDD (from COCO yolov8m), build a 9-class yolov8m-seg,
load the COCO seg weights (mask prototypes and coefficient branch), then
overwrite every tensor the detector shares with it (backbone, neck, box and
class branches; 397 tensors), and fine-tune on our **raw** polygons with the
Era 22 recipe (80 epochs, patience 20, 640, batch 16, images copied, not
symlinked). Recipe (b), SAM pseudo-masks from RDD boxes, was not run:
SAM masks of thin cracks inside a box are unreliable, it costs an extra GPU
pass over 36k frames, and the mask head learns from our polygons either way.
The variant **"backbone only"** transfers just layers 0–9 (195 tensors) and
keeps the COCO neck and head. Scripts: `ml/colab/yolo_rdd_pretrain.py` and
`ml/colab/run_rdd.sh`, a nohup driver whose stages resume after a disconnect.

**Run.** Colab Pro gave a T4; the L4 was not available. RDD pretrain: 3.5 h
time box = 10 epochs, RDD val box mAP50 0.31 → 0.54. Fine-tunes: RDD init
with seeds 42 and 1, a COCO-init control with seed 1 (same session, same
GPU), and backbone-only with seeds 42 and 1. About 5.6 h of T4 at
2.17 units/h ≈ **12 compute units** (balance 585.6). Runtime deleted.

**Results, held-out 50 frames.** Official numbers come from
`ml/yolo_flat_retrain.py eval/evalpx --extra … --tag _era24` on the Mac.
Damage pixels are scored against the flat GT, as in Era 22.

| model | mask mAP50 (GT raw) | damage px P / R / F1, conf 0.3 | same, conf 0.5 |
|---|---|---|---|
| production (2026-01-05) | 0.262 | **0.76** / 0.44 / **0.56** | **0.78** / 0.39 / **0.52** |
| raw-retrained (Era 22, COCO init, seed 42) | **0.300** | 0.57 / **0.52** / 0.54 | 0.59 / **0.45** / 0.51 |
| RDD-pretrained, seed 1 (best RDD run) | 0.207 | 0.55 / 0.43 / 0.49 | 0.63 / 0.31 / 0.41 |

All five Colab fine-tunes, scored the same way on Colab (GT rasterised from the
package's flat labels; rdd seed 1 matches its Mac numbers within 0.01–0.02):

| Colab run | mask mAP50 | P / R / F1 @0.3 | P / R / F1 @0.5 | pothole IoU @0.3 |
|---|---|---|---|---|
| COCO init, seed 1 (control) | 0.219 | 0.64 / 0.47 / **0.54** | 0.62 / 0.41 / **0.50** | **0.32** |
| RDD init, seed 42 | 0.224 | 0.60 / 0.35 / 0.44 | 0.64 / 0.25 / 0.35 | 0.07 |
| RDD init, seed 1 | 0.218 | 0.53 / 0.43 / 0.48 | 0.62 / 0.31 / 0.41 | 0.03 |
| RDD backbone only, seed 42 | 0.202 | 0.46 / 0.49 / 0.47 | 0.51 / 0.37 / 0.43 | 0.08 |
| RDD backbone only, seed 1 | 0.200 | 0.59 / 0.39 / 0.47 | 0.68 / 0.30 / 0.41 | 0.07 |

Per-class pixel IoU at conf 0.3, production → RDD seed 1 (Mac): pothole
0.10 → 0.04, alligator 0.24 → 0.09, trans 0.34 → 0.26, degradation 0.30 → 0.25,
patch 0.10 → 0.05, manhole 0.57 → 0.55; only the distractors gain (shadow
0.12 → 0.32, marking 0.04 → 0.19).

- **RDD pretraining hurts.** All four RDD-initialised runs score below the
  COCO-init control from the same session. Damage F1 drops by 0.06–0.10 at
  conf 0.3 and 0.07–0.15 at conf 0.5. None comes near the bar (production F1
  0.56 + 0.03, precision ≥ 0.65).
- **Potholes collapse** (IoU 0.32 → 0.03–0.08), and alligator cracks suffer
  too. RDD's photos are taken close up from the bumper or a dashcam, with a
  different idea of a "pothole" box. The features it learns do not carry over
  to Street View frames shot from car-roof height.
- **The backbone alone hurts as much as the full transfer**, so the problem is
  the RDD features, not the class head's semantics.
- **Seed noise is large for instance mAP** on 50 frames: COCO init gives 0.300
  with seed 42 (Era 22, L4) and 0.219 with seed 1 (T4). Damage F1 is
  steadier (0.54 for both). Read the F1 gap, not mAP.

**Decision.** Keep the production checkpoint (not swapped). Do not repeat RDD
pretraining. Better defect polygons need our own frames (the Era 14 plan:
~1.2–1.5k polygon-labelled frames, fewer classes); a public set would have to
match the Street View viewpoint and have pixel masks. Artifacts (gitignored):
`data/yolo_flat/era24/rdd_det_best.pt` (RDD detector),
`data/yolo_flat/era24/rdd_s1_best.pt` (best RDD fine-tune); metrics
`data/yolo_flat/eval_era24.json`, `eval_pixels_conf{0.3,0.5}_era24.json`.

## Lessons

1. **With little data the recipe matters, not model size** — the same backbone gave
   QWK 0.83 or junk depending on the training protocol; dinov2-base added nothing.
2. **The evaluation protocol is the real product.** Fixed folds, paired comparisons,
   and folds that separate *space*: for sequential captures random CV measures
   location, not skill.
3. **Data beats architecture:** 665 recovered images were worth more than any trick.
4. **Treat an ordinal scale as ordinal** (regression + tuned cut-points).
5. **A calibrated probability is worth more than a bare class** — the product
   promise is "good or bad, and how sure".
