# API surface inventory

*Updated 2026-12-10.* GraphQL (`/graphql`) is the product API; REST is only
the job stream. The tables below are checked against the schema objects by
`backend/scripts/check_api_docs.py` (fields, access, read-only flag, and
`schema.graphql` freshness) — change a resolver, then update its row.

## Two schemas, five access levels

`app/graphql/schema.py` builds two schemas from the same resolvers:

- **Full schema** — local dev / the always-on backend: every row below.
- **Read-only schema** — the public deploy (`PUBLIC_READ_ONLY=1`): the
  explicit `PublicQuery` allow-list: `me`, `point`, `points`, `roadQualityGrid`,
  `roadSegments`, `routeQuality`, `segmentFrames`, `job`, `activeJob`,
  `routeAlternatives`, `routingProvider`, `researchParticipants`,
  `researchAccessHealth`, `researchAccess`, `kozutSegments`, `kozutGrid` (the "RO" =
  yes rows only). Existing resolvers and permissions are reused except `job` /
  `activeJob`, which return a sanitized `PublicJob` status instead of the full
  schema's `Job`. The only mutations are the two research-participant admin
  ones (`createResearchParticipant`, `revokeResearchParticipant`, admin only,
  [research participants](#research-participants)); every other admin,
  training, settings and `getRoute` root field is absent from the schema and
  fails validation for every caller. Introspection off, unexpected errors
  masked, POST only.

Access (`app/graphql/permissions.py`):

| Access | Meaning |
|---|---|
| `anonymous` | no permission class |
| `signed-in` | `IsAuthenticated` — any identity |
| `signed-in*` | `IsAuthenticatedUnlessPublicRead` — signed in on the full backend, anonymous on the read-only deploy |
| `admin` | `IsAdmin` — admin identity required; full schema only, except the research-participant rows (RO = yes) |
| `research` | `HasResearchAccess` — Magyar Közút data: a valid research-access code or a signed-in admin (any admin on the full backend) |

Request limits (`app/graphql/limits.py`, both schemas): depth ≤ 8, aliases
≤ 10, ≤ 2000 tokens, ≤ 10 000 expanded selections across operations; cycles
are rejected and fragment costs are memoized before other validators run.
Per operation at most 1 route field (`getRoute` or
`routeAlternatives`), 1 `routeQuality`, 2 each of `points`, `roadQualityGrid`,
`roadSegments`, `kozutSegments`, `kozutGrid`, `segmentFrames`; `Point.segmentId` only under `point`. Route
endpoints given as coordinates must lie in the service area (Hungary + margin).
Location modifiers (`heading=…:`, `side_of_road:`, `via:`, `place_id:` and any
`name:value` prefix) are rejected before address fallback. Routing/geocoding HTTP attempts
have 2 s connect / 5 s read timeouts; timeouts stop fallback/retries and return
`UPSTREAM_TIMEOUT`. Route resolvers run blocking I/O in a worker thread.
Input limit violations are `BAD_USER_INPUT` errors raised before any resolver runs.

## Queries

| Field | Access | RO | Purpose |
|---|---|---|---|
| `me` | anonymous | yes | caller identity (`clerkId`, `email`, `role`, `canViewKozut`), or `null` when not signed in |
| `point` | anonymous | yes | one frame by id |
| `points` | anonymous | yes | frames for the map; `bbox` + `limit` ≤ 20 000, without `bbox` ≤ 1 000 |
| `roadQualityGrid` | anonymous | yes | zoomed-out overview: average RQI per grid cell, JSON `{cell, cells: [[swLat, swLng, avgRqi]]}` |
| `roadSegments` | anonymous | yes | road segments with quality in a viewport ([segment layer](#road-segment-layer)) |
| `kozutSegments` | research | yes | Magyar Közút pavement measurements in a viewport ([measurement layer](#magyar-kozút-measurements)) |
| `kozutGrid` | research | yes | zoomed-out Magyar Közút IRI per grid cell, JSON `{cell, cells: [[swLat, swLng, grade, iri]]}` ([measurement layer](#magyar-kozút-measurements)) |
| `routeQuality` | anonymous | yes | quality summary of a path from the stored segments |
| `segmentFrames` | anonymous | yes | the frames a segment was aggregated from |
| `getRoute` | signed-in* | no | one driving route from the selected provider; full-schema API consumers only |
| `routeAlternatives` | signed-in* | yes | up to 3 routes with quality, fastest / smoothest ([routes](#routes)) |
| `routingProvider` | anonymous | yes | selected routing source (`osm` or `google`) for map attribution; no upstream call |
| `job` | anonymous | yes | job status by id; sanitized `PublicJob` on public schema |
| `activeJob` | anonymous | yes | the running job, if any; sanitized `PublicJob` on public schema |
| `config` | admin | no | server-side Google Maps key |
| `settings` | admin | no | all settings rows |
| `availableModels` | admin | no | YOLO weight files in `data/models` |
| `rqiModelInfo` | admin | no | model card of the live RQI artifact ([model](#rqi-model-admin)) |
| `adminStats` | admin | no | usage / coverage / job stats; DINO-only RQI, separate unknown / unusable counts ([statistics](#admin-statistics)) |
| `trainingPoints` | admin | no | paged frames for the review screen, by `FilterMode` |
| `trainingStats` | admin | no | label counts and RQI distribution: manual labels first, then usable DINO; `isDino` only selects the pending analysis engine |
| `nextTrainingPoint` | admin | no | id of the next frame in review order |
| `labelQueue` | admin | no | next frames to label, by strategy ([labelling](#labelling-admin)) |
| `suspectSegments` | admin | no | unchecked main-road segments worth labelling, Budapest first ([labelling](#labelling-admin)) |
| `labelExamples` | admin | no | rubric thumbnails per scale level |
| `pairQueue` | admin | no | frame pairs for pairwise judgment |
| `modelAdmin` | admin | no | unseen labels, sprint progress, latest retrain report |
| `researchParticipants` | admin | yes | invited research participants, active first; never the codes ([research participants](#research-participants)) |
| `researchAccessHealth` | admin | yes | which database the code check reads vs the admin writes (host, database, role, Neon branch, active codes, error) |
| `researchAccess` | anonymous | yes | this request's research access: `active`, `source` (`code` / `admin` / `public` / null), `codeRejected` (a sent code is unknown or revoked) — drives the "Kutatási mód" badge |

## Mutations (full schema; RO = yes rows also on the public deploy)

| Field | Access | RO | Purpose |
|---|---|---|---|
| `processRoute` | admin | no | start a route collection + analysis job along the selected path |
| `stopJob` | signed-in | no | cancel a job |
| `updateSetting` | admin | no | change one setting |
| `applyPreset` | admin | no | change several settings at once |
| `runAnalysis` | admin | no | start an analysis job over stored frames |
| `startModelTraining` | admin | no | start a YOLO training job (not the RQI model) |
| `saveTrainingData` | admin | no | save a review-screen label (RQI, tags, polygons, comment) |
| `deleteTrainingData` | admin | no | delete a frame's label |
| `performReviewAction` | admin | no | review-screen actions, incl. automatic YOLO marking (`action_type: "auto_detect"`) |
| `detectObjects` | admin | no | YOLO detection on one image, for API consumers |
| `predictDinoRqi` | admin | no | RQI class of one image from the live model |
| `quickLabel` | admin | no | save a quick-rate label |
| `undoQuickLabel` | admin | no | revert a quick-rate label |
| `submitPairJudgment` | admin | no | store one pairwise judgment |
| `undoPairJudgment` | admin | no | delete a pairwise judgment by `clientId` |
| `startRetrain` | admin | no | start `ml/retrain.py` as a job |
| `promoteCandidate` | admin | no | make the retrained candidate the live model |
| `startRescoreAndRebuild` | admin | no | re-score stored frames, then rebuild the segments |
| `createResearchParticipant` | admin | yes | issue a personal research-access code; the code is returned only here ([research participants](#research-participants)) |
| `revokeResearchParticipant` | admin | yes | revoke a participant's code (idempotent) |

With the segmentation model, `auto_detect` returns non-overlapping polygons in
original image coordinates. At most one class owns each pixel.

## Public job status

On the public schema, `job(id)` and `activeJob` return `PublicJob` with only
`id`, `status`, `progress`, `total`, `message`, `createdAt`, `completedAt`.
`message` is a fixed string for the state (e.g. `Job failed.`), never the stored
message. `error`, `result`, `details`, `type` and `currentStep` are absent, for
every public caller including signed-in admins. The full schema keeps `Job`
and its diagnostic fields. The codegen SDL (`schema.graphql`) describes the
full schema and also includes `PublicJob` for the public contract. Frontend
`GetJob` / `GetActiveJob` select only common status fields; admin SSE still
provides detailed progress on the full backend.

## `Point`

`rqiScore` is the DINO RQI class (`dinoRqiScore`), or `null` when it is
missing or the frame is marked unusable; `rqiSource` is `"dino"` or
`"unknown"` respectively. YOLO supplies damage information only; the legacy
`rqi_display_source` setting cannot select it as product RQI. This rule also
applies to single-frame and review responses. The overview `roadQualityGrid`
averages only DINO classes from frames not marked unusable, omitting cells
without any such measurements. With Közút access (a valid `X-Research-Access` code, or the global `KOZUT_PUBLIC=1`) it is built from the
road segments instead, with the same effective quality as `roadSegments`
(Közút where eligible, the model elsewhere): each segment is sampled every
max(50 m, half a cell), weighted by length, so the overview matches the segment
layer. The JSON then also carries `kozut: true` when any cell uses Közút
data (the map shows the Magyar Közút attribution). Flag off: the frame grid
above, unchanged (no `kozut` key).

`dinoScore` / `dinoPBad` are the raw model estimate and the calibrated
bad-road probability (from `analysisMetadata`). The labeller fields
(`manualRqi`, `manualTags`, `manualAnnotations`, `manualComment`) are
**admin-only** (`admin_only_field()`): anonymous and non-admin callers get
`null` for them, without the query failing.

`captureDate` (`"YYYY-MM"`, `null` = unknown) is the Street View panorama's
**capture month** — the RQI describes the road as of that month, not as of
`createdAt` (our download time). Stored as `street_view_images.capture_date`
(`DATE`, 1st of the month; Alembic `0004`); filled at collection and download,
and for older rows by `backend/scripts/backfill_capture_date.py`
(rate-limited, re-runnable, only `NULL`s; without a `pano_id` it writes a date
only when the panorama live today predates our download month). `publish.py`
carries it to Neon. The frontend warns for images older than 4 years.

<a id="admin-statistics"></a>
## Admin statistics (`adminStats`)

`analyzedPoints` and the existing `rqiGood` / `rqiFair` / `rqiPoor` buckets count
only frames with a `dinoRqiScore` that pass the same `frame_usable()` check as
`Point`. Buckets use the canonical scale helpers: Jó or better, Közepes, and
worse than Közepes. YOLO's legacy `rqi_score` never contributes to RQI counts.

`rqiUnknown` counts usable frames without a DINO class (also `pendingAnalysis`).
`rqiUnusable` counts rejected frames, whether scored or not; these are excluded
from both the distribution and pending analysis. The groups are disjoint:
`totalPoints = analyzedPoints + rqiUnknown + rqiUnusable`, and `analyzedPoints`
is the sum of the three RQI buckets. Usage, user and job statistics are unchanged.

<a id="road-segment-layer"></a>
## Road-segment layer (`roadSegments`, `routeQuality`, `segmentFrames`)

Quality aggregated on real road geometry: OpenStreetMap ways, stitched into
roads and cut into pieces of about 200 m, each piece summarising the Street
View frames snapped onto it. All of it is **anonymous**, works on the
read-only deploy (`PUBLIC_READ_ONLY`), and reads only the pre-built
`road_segments` table — no Overpass, model or numpy at request time.

```graphql
type RoadSegment {
  id: ID!                   # "<osmWayId>:<pieceIndex>", stable across rebuilds
  path: [[Float!]!]!        # [[lat, lng], ...]
  rqi: Int                  # canonical RQI level, including human-only levels
  score: Float              # effective score on the canonical scale
  pBad: Float               # 0–1, mean P(bad) of the frames when applicable
  confidence: Float!        # 0–1, after the image-age factor for image quality
  confidenceLevel: String!  # "high" | "medium" | "low"
  nImages: Int!
  humanChecked: Boolean!    # displayed grade comes from usable human-labelled frames
  nHumanLabels: Int!
  modelScore: Float         # original model aggregate; null for non-admins
  modelRqi: Int             # original model grade; null for non-admins
  lengthM: Float!
  roadName: String          # OSM name, else ref
  highway: String           # OSM highway class
  captureDateMin: String    # "YYYY-MM", oldest / newest frame on the segment
  captureDateMax: String
  confidenceReason: String  # "few_images" | "disagreement" | "near_threshold" | "old_images" | "unlabelled_area"; null when high
  qualitySource: String!    # "kozut" | "model"
  kozutIri: Float            # length-weighted IRI in mm/m
  kozutRutMm: Float          # mean rut depth in millimetres
  kozutMeasuredOn: Date      # latest valid contributing measurement date (YYYY-MM-DD)
  streetViewUrl: String     # Street View deep link at the piece midpoint
}
type RouteQuality {
  totalLengthM: Float!
  coveredLengthM: Float!    # = sum(lengthByRqi)
  lengthByRqi: [Float!]!    # metres per class, BEST FIRST: all canonical levels, including Nagyon rossz
  meanScore: Float          # length-weighted, on the score scale; null if nothing covered
  impactScore: Float        # speed-weighted impact, lower is better (see Routes)
  worstSegments: [RoadSegment!]!
  meanRqi: Int              # unrounded mean classified with segment cut-points
}
# Query
roadSegments(bbox: [Float!]!, zoom: Int!): [RoadSegment!]!
routeQuality(path: [[Float!]!]!): RouteQuality!
segmentFrames(segmentId: ID!): [Point!]!
# Point
segmentId: ID
```

**`roadSegments`** — `bbox` = `[minLng, minLat, maxLng, maxLat]` (same order as
`roadQualityGrid`). Returns only segments with effective quality. Below **zoom 13**
it returns `[]` (the quality grid is the overview there); at most 5000
segments per call (best-supported first). Geometry is simplified with
`ST_Simplify` (Douglas-Peucker, collapsed pieces kept) at half a screen pixel for the zoom, unsimplified
from zoom 18. Unmeasured geometry is stored for matching but excluded from
this map query, so returned `rqi` / `score` are in practice never null.

- `qualitySource` is `"kozut"` with Közút access (a valid `X-Research-Access` code, or the global `KOZUT_PUBLIC=1`), the segment has an
  official grade, and coverage is at least 50%. The IRI cut-points give its
  `rqi`, and the numeric grade is used as `score`. It can appear with
  `nImages = 0`. These segments have `confidence = 1`,
  `confidenceLevel = "high"`, `humanChecked = false` and null `pBad` and
  `confidenceReason`. The card and map credit Magyar Közút Nonprofit Zrt.
  Otherwise `qualitySource` is `"model"`, the three Közút fields are null,
  and the existing image-based rules apply. `KOZUT_PUBLIC` defaults to off.
- **Research access** (`X-Research-Access: <code>` request header, any
  operation): a valid, non-revoked personal code unlocks the Közút effective
  quality for that request only. The same applies to `roadSegments`,
  `routeQuality`, `routeAlternatives` (smoothest-route ranking) and
  `roadQualityGrid`. Without a header (or with an invalid one) the answer is
  the model-only one. Every response carries `Vary: X-Research-Access`;
  coded requests get `Cache-Control: private, no-store`. Too many invalid
  codes from one client gets `429` (`RATE_LIMITED`) on further coded requests.
  Codes and their handling: [SECURITY.md](SECURITY.md#research-access-codes).
- `humanChecked` / `nHumanLabels` — human labels override the model only on
  the segment their usable, scored frames snap to (the same frame set as
  `segmentFrames`). `score` is the mean `training_data.manual_rqi`; `rqi` is
  `SCALE.nearest(score)` on the canonical scale, without model cut-points.
  Checked segments have `confidence = 1`, `confidenceLevel = "high"` and no
  confidence reason, even with one frame; the unlabelled-area cap never applies.
  `pBad` is null on checked segments. `modelScore` / `modelRqi` retain the
  model-only estimate and resolve to null for visitors. The segment card marks
  human verification publicly and shows the model comparison only to admins.
- `confidenceReason` — the factor of the confidence formula that limits it
  most (the smallest of the four factors); `few_images` whenever the segment
  has fewer than `min_images` frames; `unlabelled_area` when the
  unlabelled-area cap (below) lowered it; `null` for `confidenceLevel = "high"`.
- `streetViewUrl` — same scheme as `Point.streetViewUrl`
  (`…/maps/@?api=1&map_action=pano&viewpoint=<lat>,<lng>&heading=<h>&pitch=-20`),
  at the middle of the unsimplified piece, heading along the road. Free link,
  no API call. (It is a viewpoint link: Google picks the nearest panorama.)

**`routeQuality`** — `path` = `[[lat, lng], ...]` (at most 20 000 points and
800 km, `limits.py`); edges crossing the antimeridian are rejected. Independent
service budgets cap generated/interpolated points at 25 000, envelopes at
4 096 and matching samples at 250 000 before allocation (`BAD_USER_INPUT`).
The path is sampled every 10 m; a sample belongs to the nearest segment within
**15 m** whose direction is within **45°** of the route's (modulo 180°, so
both travel directions count). Samples more than 5 m past a segment's end do
not count, so a data gap is not credited to its neighbours.
Matching includes unmeasured roads; matching one leaves that sample uncovered
instead of borrowing a nearby measured road's score.
Only unmeasured pieces within `unmeasured_neighbourhood_m` of measured geometry
are stored (default/minimum 30 m = twice the 15 m match radius).

- `coveredLengthM` is by definition `sum(lengthByRqi)` — length that runs
  along a segment without a class is not "covered".
- `meanScore` is the length-weighted mean of the segments' `score` over the
  covered part. This includes eligible Közút-only segments when enabled.
  The same effective scores determine the smoothest alternative via
  `impactScore`. `meanScore` is null when `coveredLengthM` is 0.
- `meanRqi` classifies the unrounded mean using the segment cut-points, so
  the route badge agrees with segment colours. A mean nearest to a level
  outside the model range uses that canonical level. `null` without coverage.
- `worstSegments`: up to 5, **worst first**, **excluding
  `confidenceLevel = "low"`**, only segments the route really runs along
  (≥ 25 m, or half of a shorter segment). Same `id`s as `roadSegments`.
- A malformed path is a GraphQL error.
- Stays anonymous even though `getRoute` needs auth outside read-only mode.

**`segmentFrames(segmentId)` / `Point.segmentId`** — the frames a segment was
aggregated from (ordered along it), and the segment a frame belongs to (`null`
if none). The link is not stored: it is re-derived with the builder's own rule
(nearest segment within 20 m whose direction fits the frame heading), so
frames of a parallel or crossing road are not picked up. Only frames the
builder uses are listed (scored, not marked unusable). `Point.segmentId` costs
one small query per point — request it on a single `point`, not on a long
`points` list.
At a shared piece endpoint, the frame belongs to the following piece in the
chain's stored orientation, in either travel direction (the final end is closed).
Unmeasured pieces participate in matching but return no frames, and a match
to one gives `Point.segmentId = null`; they cannot become a detail card.

**How a segment's numbers come about** (all tunable in
`backend/config/segment_aggregation.json`, currently the ML recipe from
`ml/segment_recipe.json`; code: `backend/app/services/segment_aggregation.py`):

- Frame score = `analysis_metadata.dino_score`, else `dino_rqi_score`.
  Frame P(bad) = `analysis_metadata.dino_p_bad`, else 1/0 for a bad / good
  ordinal class. Frames with `analysis_metadata.frame_quality.usable = false`
  are skipped (no such key → used).
- The ordinal fallback is a stopgap: an integer class used as a score lands
  on (or next to) a class threshold and reads as "near_threshold".
  `backend/scripts/rescore_dino.py` re-scores stored frames with the live
  artifact (same inference path as the product, raw images, local device) and
  writes `dino_score`, `dino_p_bad` and the class; the class a frame had
  before is kept once in `analysis_metadata.dino_rqi_score_prev`, and
  `analysis_metadata.dino_artifact` records which artifact produced the
  numbers. Resumable, `--dry-run`; take a DB backup first and rebuild the
  segments afterwards.
- `aggregator`: `median_score` (current) | `mean_score` |
  `trimmed_mean_score` (`trim_fraction` from each end) | `mean_p_bad` (class
  from the median score, but mean P(bad) ≥ `p_bad_threshold` forces a bad
  class and below it a good one).
- Class = aggregated score through `thresholds`.
- `confidence = clamp((1 − e^(−n/n_ref)) · e^(−(iqr/spread_ref)²) ·
  (0.5 + 0.5·min(1, margin/margin_ref)), 0, 1) · 0.5^(max(0, age − grace_years)
  / half_life_years)` — `n` frames, `iqr` of their scores, `margin` = distance
  of the aggregated score from the nearest threshold, `age` in years from the
  segment's **newest** capture month (no age factor when unknown).
- `confidenceLevel`: `high` ≥ `confidence.high`, `medium` ≥
  `confidence.medium`, else `low`; fewer than `min_images` frames is always
  `low` (the class is still reported), except human-checked segments.
- `unlabelled_area` (`radius_km` 3, `cap_level` medium): a segment with no
  human-labelled frame within the radius is capped at the top of that level —
  a product honesty rule, not a fitted factor (measured: distance to labels does
  not predict error, see [MODEL_EXPERIMENTS.md](MODEL_EXPERIMENTS.md)). Stored
  as `road_segments.unlabelled_area` (Alembic `0007`).

**The RQI scale.** The canonical definition is
[shared/rqi_scale.json](../shared/rqi_scale.json) (rules: [shared/README.md](../shared/README.md)):
5 = Kiváló, 4 = Jó, 3 = Közepes, 2 = Rossz, 1 = Nagyon rossz since 2026-11-26.
The segment layer states it for itself in its config — `thresholds` plus

```json
"scale": {"classes": [2, 3, 4, 5], "higher_is_worse": false, "bad_class": 3}
```

— interpreted only by `RqiScale` in `segment_aggregation.py` (`classes` =
labels by ascending score; `bad_class` and everything worse is "bad"). No other
segment code compares a score or class to a literal. A backend test
(`test_rqi_scale.py`) keeps this block equal to the canonical scale and the
thresholds equal to the ML recipe (`ml/segment_recipe.json`, severity numbering)
mirrored; `scripts/sync_rqi_scale.py --flip` mirrors both files together.
`lengthByRqi` is always best first and `worstSegments` worst first, whichever
way the numbers run. Both keys are required: a missing or invalid config file
is an error, not a silent default. Stored values were converted by Alembic
`0006` (new = 6 − old) on 2026-11-26.

**Data flow.**

- Table `road_segments` (Alembic `0005`, additive): `id`, `osm_way_id`,
  `piece_index`, `geom` (LineString 4326, GiST), `length_m`, `road_name`,
  `highway`, `n_images`, `score`, `rqi`, `p_bad`, `confidence`,
  `unlabelled_area` (`0007`), `human_checked`, `n_human_labels`, `model_score`,
  `model_rqi` (`0011`), `capture_date_min/max`, `updated_at`, `kozut_iri`,
  `kozut_rut_mm`, `kozut_rqi`, `kozut_measured_on`, `kozut_coverage` (`0013`,
  populated by `scripts/apply_kozut.py`). Derived data —
  safe to rebuild. Measured pieces and unmeasured pieces within the configured
  neighbourhood are stored. `osm_way_id` is the smallest OSM way id of the stitched road.
- Builder: `cd backend && ../.venv/bin/python scripts/build_segments.py` (writes)
  and add `--dry-run` to preview without replacing the derived table
  (`--bbox minLng,minLat,maxLng,maxLat`, `--dry-run`, `--offline`,
  `--cached-only`, `--no-merge`, `--segment-length`, `--aggregator`).
  Consecutive OSM ways of one road (same name + class, unique continuation at
  the node, equal speed limits) are stitched first; each scored frame is snapped to the nearest
  road within 20 m whose bearing fits the frame heading (|Δ| < 45° mod 180);
  prints match / class / confidence stats; replaces the rows in one
  transaction. Idempotent. A `--bbox` run rewrites the roads touching the box
  and their potential unmeasured neighbours; all frames are read so neighbourhood
  membership agrees with a full build. It turns into a full rebuild when the OSM tiles, the config or
  the engine changed since the last full one. **Re-run it after changing the
  config.**
- OSM geometry comes from the public Overpass API, fetched per 0.05° tile
  that contains frames, one request at a time, raw responses cached in
  `data/osm/` — a rebuild normally needs no network. `OVERPASS_URL` overrides
  the endpoint. `--cached-only` builds a partial layer from the cached tiles
  when Overpass is slow or down.
- Jobs: a finished route job rebuilds the segments around its new frames, a
  finished analysis job rebuilds all of them (`services/tasks.py`). Best
  effort — if Overpass is unreachable for a new area the refresh is logged and
  skipped, the job still succeeds, and the next builder run catches up.
- Label writes (`quickLabel`, `undoQuickLabel`, `saveTrainingData`,
  `deleteTrainingData`) call `refresh_segments_for_labels` before commit.
  It finds the owning segment(s), reloads their exact usable frames and updates
  only their aggregates under the builder's advisory lock. No OSM request or
  geometry rebuild; label and segment updates commit or roll back together.
  Removing the final label restores the model estimate and confidence rules.
  On map return, the frontend waits for the label outbox, then refetches the
  layer and selected segment's frames; the layer response updates the card.
- Publishing: `scripts/publish.py` full-replaces `road_segments` on the target
  together with `street_view_images` (`--dry-run` reports without touching
  the target). This includes the bounded null-score neighbours needed by
  public `routeQuality`; dropping them would restore false parallel-road coverage.
  Build the segments and apply the loaded Közút measurements before publishing.
  `SEGMENT_COLUMNS` derives from the ORM and includes the derived measurements.
  Raw training labels and raw Közút rows stay local. The owner-approved
  publish runs target migrations automatically.

**Attribution (required).** The geometry is © OpenStreetMap contributors,
ODbL. Any map that draws `RoadSegment.path` must show
"© OpenStreetMap contributors" (link: `https://www.openstreetmap.org/copyright`),
whichever base map is selected.

<a id="research-participants"></a>
## Research participants (admin)

Personal codes that unlock the Magyar Közút quality for invited participants
([SECURITY.md](SECURITY.md#research-access-codes)). Each environment manages
its own `research_access` table (live = Neon, local = the local DB);
`publish.py` never copies or clears it. UI: `/admin/kutatas`.

- `researchParticipants: [ResearchParticipant!]!` — `id`, `name`,
  `createdAt`, `lastSeenAt` (local backend only; always null live, the public
  API connects read-only), `revokedAt`, `active`, `createdBy` / `revokedBy`
  (Clerk user id, `local-dev` or `cli`). At most 500, active first.
- `createResearchParticipant(name: String!): ResearchInvite!` — `{participant,
  code}`. The code is shown once (only its SHA-256 is stored); the client
  builds the link `<origin>/#kutatas=<code>`. Names: 1–120 characters, no
  control characters, one active code per name (`BAD_USER_INPUT`).
- `revokeResearchParticipant(id: Int!): ResearchParticipant!` — idempotent;
  `NOT_FOUND` for an unknown id. Clears this instance's lookup cache at once;
  other instances stop honouring the code within 60 s.

- `researchAccessHealth: [ResearchAccessDb!]!` — one row per connection:
  `web` (the code check, `DATABASE_URL`) and, when
  `RESEARCH_ADMIN_DATABASE_URL` is set, `admin` (this page's writes), each
  with `host`, `database`, `user`, `branch` (Neon timeline id, null off Neon),
  `activeCodes` and `error` (e.g. a missing `SELECT` grant). No credentials.
  Different host / branch / database or active counts mean issued codes are
  never found; the admin page shows a red warning.

- `researchAccess: ResearchAccessStatus!` — anonymous; only the caller's own
  state. `source`: `code` (valid personal code), `admin` (a signed-in admin's
  Bearer token: admins see the research data without a code), `public`
  (`KOZUT_PUBLIC`) or null. `codeRejected`: a code was sent but is unknown or
  revoked; the frontend then drops it and says so.

The four participant fields above are `IsAdmin` (anonymous and non-admin get `FORBIDDEN`). On the
public deploy the admin is a Clerk user listed in `ADMIN_USER_IDS` (bearer
token, no cookies), and writes go through `RESEARCH_ADMIN_DATABASE_URL`
(`UNAVAILABLE` when unset). Changes: at most 30 per admin per 10 minutes
(`RATE_LIMITED`), each audit-logged (`research_access.audit`: actor,
participant id and name, never the code).

<a id="routes"></a>
## Magyar Közút measurements

`kozutSegments(bbox: [Float!]!, zoom: Int!): [KozutSegment!]!` reads the
compact national layer `kozut.layer` (Alembic `0017`, ~356k measured 100 m
sections, geometry simplified by ~2 m), built locally from `kozut.meres` by
`scripts/load_kozut.py` and copied to Neon by `publish.py --with-kozut`.
Access `research` (`HasResearchAccess`): a valid research-access code or a
signed-in admin's verified token; on the full (local) backend any admin
identity, including `AUTH_MODE=disabled`. Others get `FORBIDDEN`.
`me.canViewKozut` follows the same rule.

The viewport uses `roadSegments` limits and bbox order. Below zoom 13 the
query returns `[]`. It returns up to 5,000 sections in source order
with a simplified WGS84 GeoJSON line geometry (`geojson`).
`id` is `<region>:<rid>`. `roadNumber` is text, `iri` is in mm/m, and
`rutMm` is in millimetres. Missing measurements are null.
`measuredOn` is the later of the Roadmaster and RST dates (ISO day, or null when invalid).
`iriGrade` is the canonical palette level for IRI, using the inclusive
cut-points in `backend/config/kozut_iri_cutpoints.json`. The source is Magyar
Közút Nonprofit Zrt.

`kozutGrid(bbox: [Float!]!, zoom: Int!): JSON` is the zoomed-out companion
(same `research` access, both schemas, same viewport limits). Below zoom 13 it returns
`{cell, cells: [[swLat, swLng, grade, iri]]}` with the `roadQualityGrid` cell
size for the zoom: `iri` is the section-length-weighted IRI (mm/m) of the
sections whose midpoint lies in the cell, and `grade` its level by the same
cut-points. At zoom 13 and above it returns no cells. It reads
`kozut.meres_cells` (Alembic `0014`): zoom-12 cells precomputed by
`scripts/load_kozut.py` (or `load_kozut.py --derived-only`, which also rebuilds `kozut.layer`). Every coarser
zoom's cell is an exact union of them, so the query only regroups.

## Routes (`getRoute`, `routeAlternatives`)

`routeAlternatives(origin, destination)`: up to 3 driving routes from ONE
routing request (OSRM `alternatives=2` = up to two alternatives), each
with `distanceM`, `durationS`, `summary`, `points`, its `quality`
(`RouteQuality` from the stored segments, no extra upstream call) and `coverage`.
`fastestIndex`; `smoothestIndex` = lowest speed-weighted impact among routes at
most `ROUTE_SMOOTH_MAX_EXTRA_DURATION` (0.2 = +20 %) slower than the fastest
AND with at least the module constant `SMOOTHEST_COVERAGE_FLOOR` (0.1) measured;
`null` when none qualifies. `minCoverage` reports this eligibility floor.
Each route's `isSmoothest` marks that relative winner even with low coverage.
`smoothestConfident: Boolean!` is true only when `isSmoothest` is true AND its
unrounded coverage meets `ROUTE_SMOOTH_MIN_COVERAGE` (0.5). The planner shows
the green "Legsimább" badge when confident, otherwise a muted "Legsimább?"
badge with a coverage tooltip. Quality is compared through `app.core.rqi_scale` (direction-free).
The planner uses it instead of `getRoute`.
`getRoute` is available only on the full schema; public callers use
`routeAlternatives`.

`app/services/routing.py` selects `ROUTING_PROVIDER=osm` (default, no key or
paid fallback) or `google` (existing Directions/Geocoding path and Google key).
OSM driving routes use `ROUTING_OSRM_URL` (default
`https://routing.openstreetmap.de/routed-car`), `/route/v1/driving/lng,lat;lng,lat`,
`overview=full`, `geometries=polyline`, `steps=true` (needed for summaries on
the FOSSGIS server version); summaries join `legs[].summary`.
Text endpoints first use `ROUTING_NOMINATIM_URL` (default
`https://nominatim.openstreetmap.org`), `/search` with `countrycodes=hu`,
`limit=1`, `accept-language=hu`, `format=jsonv2`. Resolved coordinates are also
checked against the HU service area. A public OSM plan uses at most two
uncached geocodes plus one routing attempt; no retries, redirects or provider
fallback. Coordinate-only plans need one routing attempt. Google keeps its
existing public one-Directions-call behavior, with no geocoding fallback.

Both providers reserve the combined `ROUTING_DAILY_CAP` budget (default 300;
legacy `GOOGLE_DIRECTIONS_DAILY_CAP` remains an alias) before each attempt.
Timeouts are 2 s connect / 5 s read (`UPSTREAM_TIMEOUT`); OSM HTTP 429 and
budget exhaustion return `RESOURCE_EXHAUSTED`. Upstream error bodies are never
returned. OSRM and Nominatim each have a process-wide one-request-per-second
throttle; Nominatim has a shared 256-entry, 24-hour LRU cache, including misses.
Requests identify as `simaut.hu road-quality map (+https://simaut.hu)`.

The frontend reads `routingProvider` with the plan and credits the selected
source in Leaflet attribution while the route is displayed (also when the
planner is collapsed): **Útvonal: OSRM · FOSSGIS**, with a **Térkép javítása**
link to `https://www.openstreetmap.org/fixthemap`, or **Útvonal: Google Maps**
for explicit Google mode. Existing © OpenStreetMap contributors/ODbL credit
stays visible. Custom hosts need their operator's credit checked as well.
Use is limited to moderate, user-triggered plans: no autocomplete, bulk,
scraping or confidential input. Endpoint URLs can be changed without client
updates. The [FOSSGIS policy](https://routing.openstreetmap.de/about.html) and
[Nominatim policy](https://operations.osmfoundation.org/policies/nominatim/)
apply across all users/instances; process throttles and instance caps alone
do not enforce an application-wide limit. See [SECURITY.md](SECURITY.md) for
deployment duties before scaling public hosts.

`processRoute(input: {origin, destination, path})` (admin, full schema only)
collects frames along the selected alternative's `path` (`[[lat, lng], ...]`),
without another routing or geocoding call. The optional path must have
2–20 000 points, total length ≤ 800 km, and every coordinate inside the Hungary
service area; the existing `limits.py` path and endpoint validators apply.
Omitting `path` retains endpoint-based route lookup for API consumers.

**Speed-weighted impact (T-47).** `RouteQuality.impactScore` (also inside each
route alternative): the average number of levels below Kiváló per measured
metre, where each metre counts by its speed ÷ 50 km/h — a defect at 90 km/h
weighs 1.8×, at 30 km/h 0.6×; a Kiváló stretch costs 0 at any speed. Lower is
better. Speed = OSM `maxspeed` (stored as `road_segments.maxspeed_kmh`, Alembic
0008, filled by `build_segments.py`), else a default per `highway` class from
`backend/config/route_scoring.json` (editable without a rebuild). Labels stay
surface-only; speed only enters route comparison. `meanScore` is unchanged.

<a id="labelling-admin"></a>
## Labelling (admin, full schema only)

Resolvers in `app/graphql/label_queue.py`, selection logic in
`app/services/label_queue.py` (`tests/test_label_queue.py`). The quick-rate
screen is `/training/quick`; the model guess is hidden until a frame is rated.

`suspectSegments(area: SuspectArea, limit: Int = 300)` powers the admin list at
`/training/segments`. It selects unchecked segments (`human_checked = false`)
with at least 5 images, a canonical RQI at or worse than `SCALE.value_of("fair")`,
and highway `motorway`, `trunk`, `primary`, `secondary` or `tertiary`.
`SuspectArea` is `BUDAPEST` (PostGIS centroid inside inclusive lon 18.92–19.34,
lat 47.35–47.62) or `OTHER`; omit it to return both. Ordering: Budapest first,
then trunk / primary / secondary / tertiary / motorway, trimmed road name, id.
`items` contains `id`, `roadName` (empty for unnamed roads), `highway`, `lengthM`,
`nImages`, `rqi`, nullable `score`, `area`, `estimatedFrames`.
`totals { area count estimatedFrames }` always describes both complete areas,
before the area filter and item limit (clamped to 0–1000).
Estimated frames = `max(1, round(length_m / label_queue.DUP_RADIUS_M) + 1)`;
the UI estimates 7 seconds per frame. Selection uses one SQL read, with pure
ordering/grouping in `app/services/suspect_segments.py`. Checked segments drop
out on the next read after `refresh_segments_for_labels`; the list refetches
on entry and segment completion waits for pending label saves before finding
the next suspect segment.

`labelQueue(strategy: LabelQueueStrategy = MIXED, limit: Int = 20,
excludeIds: [Int!], segmentId: ID, dense: Boolean = false)` optionally targets
one map segment. With `segmentId`, it uses `segment_read.frame_ids_on_segment`
(and its shared `match_frames_to_segment` rule): only that segment's scored,
usable frames, ordered along it, with images on disk. By default it serves
about one frame per `label_queue.DUP_RADIUS_M` (50 m). Existing human-labelled
usable frames on the same segment cover their neighbourhood, including when
an already-labelled image is missing on disk. Held/skipped `excludeIds` also
reserve their neighbourhood during refills. `dense: true` retains all available
frames, including labels for blind relabelling, in segment order; only exact
`excludeIds` are then removed. This scope overrides `strategy`; without a
`segmentId` all strategies below are unchanged and `dense` has no effect.
Missing/unmeasured segments yield an empty queue, never a fallback.

The nullable `segment { id roadName totalFrames sampledFrames spacingM }`
supplies the header: `totalFrames` counts usable segment frames available on
disk, `sampledFrames` counts the sample before client exclusions and `limit`,
and `spacingM` is 50 (0 in dense mode). Counts reflect current labels and may
fall during the session. This remains admin-only and absent from the public
read schema.

| `labelQueue` strategy | Serves |
|---|---|
| `MIXED` (default) | `UNCERTAIN` and `DIVERSE` interleaved |
| `UNCERTAIN` | model score closest to a class cut-point, round-robin over the three boundaries, Budapest first on near-ties |
| `DIVERSE` | ≥ 150 m thinning, one frame per 1 km cell per round (grid of `ml/spatial_cv.py`), emptiest cell first |
| `SPRINT` | learning-curve sprint on new streets: emptiest 1 km cells, Budapest first, ≤ 1 frame per 75 m, every 4th from the frames the model rates best |
| `WEAK_SPOTS` | Era 16 targets: 45% motorway/trunk (+ `_link`) frames predicted Kiváló, 45% inner Budapest (approx. V–IX) frames predicted Közepes, 10% Budapest frames in 1 km cells without a label; shared ≥ 150 m thinning, hash-shuffled blind order |
| `RECHECK` | already-labelled frames served blind: first `data/vlm/label_audit.csv` (human vs model OOF and VLM disagreement), then a random sample stratified by the old level |

Each item carries why it was picked (`reason`, `area`, `boundary`,
`uncertainty`, `cellLabels`) and the model guess (`modelScore`, `modelRqi`,
`modelPBad`). `stats` adds `sprintLabelled / sprintTarget` (progress bar; the
page suggests `make retrain` after every 200; both `SPRINT` and `WEAK_SPOTS`
contribute new labels) and
`rechecked / recheckSame / recheckWithinOne` (the owner's self-consistency on
the random re-check sample).

- Without `segmentId`, unlabelled strategies serve frames with an image on disk and no
  `manual_rqi`, excluding frames marked `frame_quality.usable = false`;
  frames < 50 m from a labelled frame and repeat panoramas are
  excluded, and no two served frames are < 50 m apart (incl. `excludeIds`).
- `WEAK_SPOTS` rules live in `backend/config/weak_spots.json` (restart the
  backend after editing). `share` is a non-negative relative weight (zero
  disables a rule); dry rules yield to the others. `predicted_level` is a
  canonical scale **key**, resolved using the live tuned cut-points, never
  rounding the score. Optional `highways`, `bbox` (south/west/north/east,
  half-open), `area`, and `unlabelled_cells` filters combine with AND.
  The inner bbox is the coverage report's `inner (V-IX)` box, not district
  polygons. Highway uses the measured segment's OSM class via the same
  heading-aware matching as `Point.segmentId`, including all rival geometry.
  `thin_radius_m` applies across all rules and against labels/`excludeIds`
  (minimum 50 m). Selection uses weighted shares and diverse spatial ordering;
  a separate stable hash shuffles the final batch, with generic `weak_spots`
  reasons and no boundary/uncertainty hints. There is no repeating rule schedule.
  Rule pools may overlap; each frame is served only once. Counts on real data:
  from `backend/`, run the project interpreter with
  `scripts/weak_spots_report.py` (read-only, no network or inference).
- Model outputs are converted from the model's severity orientation to the
  canonical scale (`app.core.rqi_scale`). The model only predicts the scale's
  `model_levels` (Kiváló … Rossz), so the queue is also how Nagyon rossz labels
  get collected. Scores: `analysis_metadata.dino_score`, else
  `data/cache/frame_scores.csv` (`backend/scripts/score_frames.py`).
- `labelExamples(perClass)`: integer-labelled frames whose out-of-fold
  prediction agrees best with the label (`ml/cache/oof_table.csv`); levels
  without OOF rows fall back to the live model score.
- `quickLabel(input: {pointId, rqi, strategy, reason, revealedModel,
  elapsedMs})` — `rqi` is any level of `shared/rqi_scale.json`. Upserts
  `training_data.manual_rqi` (same row as `saveTrainingData`; annotations, tags
  and comment kept), context in `meta_data.quick_label`. Overwriting an existing
  label appends `{timestamp, old, new, strategy, reason, direction}` to
  `meta_data.relabel_history`.
- `undoQuickLabel(pointId)`: deletes a row it created (if nobody annotated
  it), else restores the previous `manual_rqi`; never touches review-page labels.
- **Pairwise:** `pairQueue(limit, excludeIds)` → pairs the model scores within
  0.25 levels, ≥ 500 m apart, never judged before. `submitPairJudgment(input:
  {clientId, frameAId, frameBId, result: A|B|EQUAL, elapsedMs})` stores one row
  in `pair_judgments` (Alembic `0009`; retry-safe by `clientId`).
  `ml/pairwise_scores.py` fits Bradley–Terry scores from them
  (`ml/cache/pairwise_scores.csv`, experiments only).

<a id="rqi-model-admin"></a>
## RQI model (admin)

- `rqiModelInfo` — model card of the live artifact: `version`, `backbone`,
  `recipe`, `head`, `nTrain`, CV metrics (`qwk`, `mae`, `exactAcc`,
  `badRoadAcc`, `badRoadAuc`), where they come from (`metricsSource`,
  `metricsProtocol`, `metricsMeasuredOn`), segment-level and new-area numbers
  (`segmentQwk`, `segmentLengthM`, `newAreaQwk`), `scaleMeaning`;
  `available = false` when no artifact is loaded.
- `modelAdmin` (`app/graphql/model_admin.py`, logic in
  `app/services/model_ops.py`) — labels the champion has not seen (not in
  `ml/cache/dataset_v2.csv`) by area and level, sprint progress, the
  learning-curve hint, and the latest retrain report in plain Hungarian (from
  `ml/cache/retrain/<run>/summary.json`).
- `startRetrain` → job id; runs `ml/retrain.py` (= `make retrain`), progress
  over the SSE job stream. Never promotes.
- `promoteCandidate(confirm: "ÉLESÍTÉS")` — only with the exact phrase, an
  existing candidate and a PASS gate; keeps
  `ml/cache/rqi_model.<UTC>.bak.joblib`, swaps atomically, reloads the live
  model, refreshes `ml/model_card.json` as a job.
- `startRescoreAndRebuild` → job id; `rescore_dino.py`, then
  `build_segments.py --offline` (offered after a promotion).

One model job at a time.

## REST (full backend only)

| Endpoint | Purpose |
|---|---|
| `GET /api/v1/job/{id}/stream` | SSE job progress for the frontend (EventSource cannot do GraphQL) |

`tests/test_api_surface.py` pins the router to this one route. `/images`,
`/previews` and `/api/v1/exports` serve files, not business data. The
read-only deploy serves `/graphql` alone.

## Removed

- REST `GET /api/v1/points`, `GET /api/v1/points/{id}`,
  `POST /api/v1/process-route`, `GET /api/v1/job/{id}`,
  `POST /api/v1/job/{id}/stop`, `GET /api/v1/jobs/active` (2026-11-26, T-65) —
  no caller; the GraphQL fields of the same names cover them.
- REST `POST /api/v1/inference/detect` — covered by `detectObjects` /
  `performReviewAction`.
- REST `GET /api/v1/config` (2026-11-26) — handed the server-side Google Maps
  key to anonymous callers; the GraphQL `config` field became admin-only for
  the same reason.
