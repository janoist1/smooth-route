# Public API: security and cost limits

*Status 2026-11-27 (T-107 free routing; T-105 public API limits retained).*

The round-1 API (`PUBLIC_READ_ONLY=1`, Vercel → Neon) is anonymous. Anything a
stranger can call consumes capacity: public OSM routing/geocoding services,
Neon compute and egress, Vercel function time and bandwidth. Route planning
defaults to free OSRM + Nominatim (`ROUTING_PROVIDER=osm`), without a Google key
or automatic paid fallback. Explicit `ROUTING_PROVIDER=google` retains paid
Directions/Geocoding. Street View collection remains on Google, locally only.
The code caps every **single request** and applies a best-effort daily routing budget;
per-IP rates and hard money caps live in
the dashboards (owner checklist below). Nothing here knows who is calling.

## What the public deploy serves

| Surface | Public deploy | Local dev |
|---|---|---|
| `POST /graphql` (read schema) | yes | full schema (reads + mutations) |
| `GET /graphql` (queries via GET, GraphiQL) | no | yes |
| `/health`, `/` | yes | yes |
| REST job stream `/api/v1/job/{id}/stream` (the only REST route left, T-65), `/images/*`, `/api/v1/exports/*`, `/previews` | **not mounted** | yes |
| `/docs`, `/redoc`, `/openapi.json` | no | yes |
| Introspection (`__schema`, `__type`; `__typename` is fine) | no | yes (codegen) |
| Unexpected exception text in errors | masked (`Unexpected error.`, logged server-side) | shown |
| `job` / `activeJob` | `PublicJob`: state, progress, generic message and timestamps; no stored diagnostics | full `Job`, including message/error/result |
| CORS | `ALLOWED_ORIGINS`, no credentials, GET/POST/OPTIONS; request headers `Content-Type`, `Authorization`, `X-Research-Access` | any `localhost`/`127.0.0.1` port |
| Magyar Közút quality + national Közút layer (`kozutSegments`, `kozutGrid`) | only with a valid research-access code or a signed-in admin ([below](#research-access-codes)) | same (any admin locally) |

Wiring: `backend/app/main.py`; security headers on every response:
`backend/app/core/security_headers.py`; frontend headers: `frontend/vercel.json`.

## Request limits (`backend/app/graphql/limits.py`)

Registered in `schema.py` via `schema_extensions(public=...)`. Rejections happen
**before execution** (no DB row read, no upstream call) and carry
`extensions.code = "BAD_USER_INPUT"`.

| Limit | Value | Why |
|---|---|---|
| Tokens per document | 2 000 | frontend max ~150; Strawberry's own `MaxTokensLimiter` is a no-op on the async (HTTP) path in 0.287, so `MaxTokensParser` replaces it |
| Expanded selections per document | 10 000 | iterative, cycle-safe, memoized per selection set/fragment; checked before depth/aliases and GraphQL validation; repeated spreads count toward the budget |
| Query depth | 8 | frontend max 3 (introspection not counted) |
| Aliases | 10 | frontend uses none |
| `getRoute` + `routeAlternatives` per request | 1 in total | OSM: at most 1 routing attempt + 2 uncached geocodes; Google public: 1 Directions attempt; no retries |
| Routing + geocoding per Pacific day | `ROUTING_DAILY_CAP=300` combined attempts (legacy `GOOGLE_DIRECTIONS_DAILY_CAP` alias; 0 blocks all) | reserve before every call, including failed attempts; local and public modes, both providers |
| `routeAlternatives` route quality | only for returned routes ≤ 800 km and ≤ 20 000 points; longer ones come back unmeasured (coverage 0) | The upstream picks the route: a text destination abroad could mean 3 × 2 000 km of matching |
| `Point.segmentId` | only below `point(id)`; refused under `points` / `segmentFrames` | one PostGIS query per point (~5 ms locally, a Neon round trip in prod): `points(limit: 20000) { segmentId }` = 20 000 queries |
| `segmentFrames` per request | 2 | ~10–35 ms each |
| `getRoute` / `routeAlternatives` origin/destination | ≤ 200 chars, no control chars; decimal `lat,lng` must be inside `SERVICE_AREA` (HU + margin); other numeric formats and `name:value` location modifiers are rejected | no `heading=…:`, `side_of_road:`, `via:` or `place_id:` address fallback |
| `points` | `limit` ≤ 20 000 with bbox (= frontend `MAP_POINT_LIMIT`), ≤ 1 000 without; `offset` ≤ 100 000; bbox exactly 4 numbers, ≤ 1 deg² | a 3-element bbox used to be ignored → whole table |
| `roadQualityGrid`, `roadSegments` | zoom 0–22; bbox no larger than an 8K screen at that zoom (×2); no bbox only up to zoom ~5 | stops "street zoom over the whole country" |
| `routeQuality(path)` per request | 1 | |
| `routeQuality(path)` | ≤ 20 000 points (= `segment_read.MAX_PATH_POINTS`), ≤ 800 km total; antimeridian-crossing edges rejected | matcher costs ~1.1 ms CPU per km (benchmarked) |
| Path allocations (independent service guards) | ≤ 25 000 interpolated points, 4 096 envelopes, 250 000 matching samples | count before allocating outputs, even outside the GraphQL guard; rejects with `BAD_USER_INPUT` |
| `points`, `roadQualityGrid`, `roadSegments` per request | 2 each | |
| `config` (server Google key) | refused on the public schema | defense in depth for the QA fix |
| Label queue (`labelQueue`, `quickLabel`, undo, re-check) | not on the public schema; `IsAdmin` on the full schema | |

Routing/geocoding HTTP attempts use **2 s connect / 5 s read** timeouts,
without automatic retries. OSM redirects are disabled as well. Timeouts stop
processing and return generic `UPSTREAM_TIMEOUT`; OSM HTTP 429 returns
`RESOURCE_EXHAUSTED`, other upstream failures use generic `UPSTREAM_ERROR`.
OSM errors never contain upstream bodies, URLs or addresses, even in logs.
Google client logs still pass through `secret_scan.redact_secrets` (the SDK can
include `key=` in exception URLs). Both route resolvers offload blocking I/O
to a worker thread; alternatives keep their DB session/matching there too.

Coordinate parsing accepts only decimal `lat,lng`, with optional whitespace
around the comma. Numeric alternatives such as `47.5 19.04`, semicolons,
explicit plus signs, Unicode minus signs and N/E prefixes are rejected.
Location modifiers and any `name:value` prefix are rejected before address
fallback. OSM text endpoints use Nominatim's HU-only search and resolved
coordinates must pass `validate_route_endpoints` before OSRM. A plan uses
zero to two geocodes followed by at most one routing call. Cached geocodes
(including empty results) consume no request budget. Google retains its old
behavior: public mode always at most one Directions call, no geocoding
fallback; local mode with either endpoint a coordinate uses at most one
Directions call, two addresses may use up to four combined calls on a miss.

The combined daily counter (`backend/app/services/directions_quota.py`) uses
an exclusive file lock and atomic JSON replacement, with a separate default
counter per provider. Days reset at midnight US Pacific time for backward
compatibility. Local storage is `DATA_DIR/quota/osm_routing.json` (Google:
`google_directions.json`); public mode uses the same names under
`/tmp/smooth-route/quota/`. `ROUTING_QUOTA_PATH` overrides the path; legacy
`GOOGLE_DIRECTIONS_QUOTA_PATH` still works when unset. `ROUTING_DAILY_CAP`
takes precedence over the legacy cap setting. Corrupt or unwritable storage
blocks calls; exhaustion returns `RESOURCE_EXHAUSTED`.
Vercel's filesystem is ephemeral and not shared across instances: this is a
**per-instance, best-effort cap**, lost on replacement/restart. It does not
provide a deployment-wide counter or rate limiter. If Google is enabled,
only its separately configured Cloud quotas provide a hard spending cap;
budget alerts do not enforce one. Offline tests do not verify dashboards.

## OSM public service policies and attribution (T-107)

Policies checked 2026-11-27:
[FOSSGIS routing](https://routing.openstreetmap.de/about.html), linking the
[full FOSSGIS terms](https://www.fossgis.de/arbeitsgruppen/osm-server/nutzungsbedingungen/),
and [Nominatim](https://operations.osmfoundation.org/policies/nominatim/).
The full German FOSSGIS page was access-blocked during the check; the
operator's English policy excerpt supplies the routing requirements below.
These are donated public services with limited capacity, not unlimited free
infrastructure. The application owner remains responsible for their use.

- All OSM requests identify the app with
  `User-Agent: simaut.hu road-quality map (+https://simaut.hu)`; no personal
  e-mail or user credentials are sent.
- **Both** OSRM and Nominatim are serialized and paced at at most one request
  per second per process (independent locks, shared by worker threads and
  service objects). A 256-entry, 24-hour in-process LRU stores Nominatim hits
  and misses; concurrent duplicate searches coalesce into one lookup.
- Only explicit, moderate, end-user route plans and their selected-path jobs
  may use these hosts. No autocomplete, periodic lookup, bulk geocoding,
  scraping or load tests. Do not submit personal/confidential material.
  Nominatim is not exposed as a generic address-search API.
- Public-service limits apply to the **whole application**, summed over users
  and instances. Before deploying more than one worker/instance against these
  hosts, provide one shared rate-limited proxy/cache, or change the URLs to
  separately hosted services. Per-process throttles and daily caps do not
  meet that aggregate requirement by themselves. A serverless fleet must not
  rely on these local guards as its only policy enforcement.
- `ROUTING_OSRM_URL` and `ROUTING_NOMINATIM_URL` allow switching hosts without
  a frontend/software update. Check custom operators' policies and credits.
  Do not automatically switch to paid Google when a public host fails.
- OpenStreetMap-derived data is under **ODbL**; preserve attribution and any
  applicable share-alike duties on redistributed databases. The map keeps
  its © OpenStreetMap contributors/copyright link. While a planned OSM route
  is displayed, Leaflet also credits **Útvonal: OSRM · FOSSGIS** and shows
  **Térkép javítása** linking to `https://www.openstreetmap.org/fixthemap`.
  Attribution remains visible when the route panel is collapsed. Explicit
  Google mode displays its routing credit instead.

The validators are plain functions; call them first thing in a resolver when
it is used outside the guard (e.g. a REST endpoint or a renamed argument):
`validate_points_args`, `validate_grid_args`, `validate_segments_args(zoom, bbox)`,
`validate_route_endpoints`, `validate_route_path(path) -> [(lat, lng)]`.
Admin data on a public type: `admin_only_field()` in `permissions.py` (null for
non-admins, no error).

For local public-schema probes, `.claude/launch.json` → `api-readonly-8004`
sets public mode with Clerk unconfigured and the Google key blanked. OSM
planning still contacts public services without a key: mock the routing
client or set `ROUTING_DAILY_CAP=0` for zero-upstream probes. Never load-test
the live URLs.

## Research access codes

Magyar Közút measurements are licensed for research. On the public site they
reach only participants the owner invites by hand:

- **Where codes live:** each environment's own `research_access` table
  (Alembic `0015`/`0016`): live = Neon, local = the local DB. Nothing is
  copied between them; `publish.py` only migrates the table and checks the
  web role's `SELECT` grant (it never deletes or syncs codes).
- **Admin page** `/admin/kutatas` ("Kutatási résztvevők"): list (name,
  created, last seen, status), add (the invite link
  `https://simaut.hu/#kutatas=<code>` with a copy button, **shown once**),
  revoke. The same page works locally (`AUTH_MODE=disabled`, local DB) and
  live. API: `researchParticipants`, `createResearchParticipant`,
  `revokeResearchParticipant` ([API_SURFACE.md](API_SURFACE.md#research-participants)).
  Local fallback: `backend/scripts/research_access.py add|list|revoke`
  (whatever `DATABASE_URL` points at).
- **Who may manage:** `IsAdmin`. Live, the admin is a Clerk user whose id is in
  `ADMIN_USER_IDS`: the public deploy never reads or writes the `users`
  table (its DB role is read-only), so the env list is the only admin source
  there. The Clerk session JWT travels as `Authorization: Bearer` (no
  cookies; CORS `allow_credentials=False`), so there is no CSRF surface. In
  `PUBLIC_READ_ONLY` mode these three fields are the only admin roots and the
  two mutations the only mutations; everything else stays absent from the
  schema. Clerk loads only under `/admin…` or when the browser already has a
  Clerk session: anonymous map visitors download no Clerk code and see no
  sign-in button.
- **Writes, least privilege:** live writes go through
  `RESEARCH_ADMIN_DATABASE_URL`, a role with `SELECT, INSERT` on
  `research_access`, `UPDATE` on `revoked_at, revoked_by` only and the id
  sequence (SQL: [RELEASE.md](RELEASE.md#research-admin-one-time-setup)). The
  web `DATABASE_URL` stays read-only. Without it the mutations answer
  `UNAVAILABLE`.
- **Code:** `secrets.token_urlsafe(24)` (192 random bits, 32 url-safe chars),
  generated by the backend and returned once. Only `sha256(code)` is stored
  (a fast hash is enough at this entropy); it cannot be shown again, only
  revoked and replaced. The code is in the URL fragment, which browsers never
  send to a server, so it stays out of Vercel request logs and `Referer`
  headers. (Links issued before 2026-12-10 used `?kutatas=`; those are still
  accepted but did reach the frontend host's log — reissue them if that log
  may have been exposed.)
- **Audit:** every add / revoke logs `research_access.audit` (actor = Clerk
  user id, participant id and name; never the code) and stores the actor in
  `created_by` / `revoked_by`. At most 30 changes per admin per 10 minutes
  (per instance; `RATE_LIMITED`).
- **Diagnostics:** the admin page's "Kódellenőrzés" box compares the
  database the code check reads (`DATABASE_URL`) with the one the page writes
  (`RESEARCH_ADMIN_DATABASE_URL`): host, database, role, Neon branch, active
  codes, read error. A well-formed code that is not found logs (at most once
  a minute per instance) `research-access code not found; lookup db: …` with
  the same fields — never the code or a URL.
- **Participant names** are stored in that environment's DB (live: Neon). The
  web role can read the table server-side, but no anonymous field returns it.
- **`last_seen_at`** is recorded by the local backend only; live it stays
  empty (the public API connects read-only and must not write per request).
- **Browser:** the frontend moves the code from the URL fragment to
  `localStorage` (`history.replaceState`, so it leaves the address bar and
  history). The frontend sends it as
  `X-Research-Access` on every API call, shows "Kutatási mód" with a
  "Kilépés" button that clears it. It asks `researchAccess` once per page
  load: a rejected (unknown / revoked) code is dropped and the badge says
  "A kutatási kód már nem érvényes" instead of claiming research mode.
- **Admins:** a signed-in admin (verified Clerk Bearer token, `ADMIN_USER_IDS`
  on the public deploy) gets Közút quality without a code
  (`app/graphql/context.py`). Only a real token counts: `AUTH_MODE=disabled`
  alone does not switch it on. Requests with an `Authorization` header are
  `Cache-Control: private, no-store` like coded ones.
- **API** (`app/core/research_access_middleware.py`): validates the header
  (shape check, then a hash lookup cached 60 s per instance; DB errors fail
  closed and are logged as `research-access lookup failed`, e.g. a read-only
  role without `SELECT` on `research_access`) and turns on Közút quality for
  that request only. The verdict travels in the ASGI scope
  (`request.state`) and the GraphQL layer sets the flag read by
  `kozut_enabled()` around each execution (`ResearchAccessExtension`): a
  context variable set in the middleware alone did not reach the resolvers on
  Vercel's Python runtime (2026-12-11). Every
  response has `Vary: X-Research-Access`; coded responses `Cache-Control:
  private, no-store`, so no shared cache or CDN can serve them to others.
  More than 10 invalid codes per client in 10 minutes → `429` for coded
  requests from that client (per instance, best effort, like the Directions
  quota). Each lookup reserves its slot before the DB check, so a burst of
  concurrent different codes cannot overshoot the cap; concurrent requests
  with the same code share one slot. CORS preflights are not validated.
- **Revoke** on the admin page. **Accepted window:** the instance that handled
  the revoke stops honouring the code at once; another warm instance that
  validated it shortly before keeps honouring it for up to 60 s (lookup cache
  TTL). Redeploy the backend for an instant cut-off. A leaked code → revoke it
  and issue a new one.
- **National layer:** `kozutSegments` / `kozutGrid` serve the whole Közút
  network (`kozut.layer`, `kozut.meres_cells`, copied to Neon only by
  `publish.py --with-kozut`; a bare publish empties them) under the same rule
  (`HasResearchAccess`). The web role reads them via migration `0017`'s grants.
- **Global override:** `KOZUT_PUBLIC=1` serves Közút quality to everyone.
  Keep it off until Magyar Közút's written OK.
- **Local dev** runs with `AUTH_MODE=disabled` (everyone is admin, raw Közút
  data included), so `make dev` binds to `127.0.0.1` only.

## Owner checklist (dashboards only)

Status 2026-11-27: items 1–3 done in Google Cloud (old key deleted, keys
`simaut-prod-server` and `simaut-local-mac`, Directions + Geocoding v3 quotas
300/day and 30/min). Left for the owner: paste the keys into Vercel and `.env`;
items 4–7.

1. **Rotate the Google Maps key** — it was readable anonymously from the live API
   (`/api/v1/config`, GraphQL `config`) since the round-1 launch. Create a new key,
   put it into the Vercel backend env, redeploy, then delete the old key.
2. **Split and restrict keys** (Google Cloud → APIs & Services → Credentials):
   - Default OSM planning needs no Vercel Google key. For explicit Google mode,
     *Vercel server key*: API restriction = **Directions API + Geocoding API** only.
     An HTTP-referrer restriction does not work for server-side calls, and
     Vercel has no fixed egress IP — so the API restriction + quotas are the guard.
   - *Local Mac key* (`.env`): Street View Static + Metadata; add Directions/
     Geocoding only for explicit Google mode. IP restriction if the home IP is static.
   - The frontend needs no Google key (Leaflet tiles, Street View deep links).
3. **Hard quotas** (APIs & Services → each API → Quotas): Directions and
   Geocoding e.g. 300 requests/day and 30/minute; Street View Static per day on
   the local key. These are the real money cap.
4. **Budget alert** (Billing → Budgets & alerts): e.g. $5/month, e-mail at 50/90/100 %.
   Alerts do not stop spending — the quotas do.
5. **Vercel Firewall** (backend project → Firewall): rate-limit `/graphql`, e.g.
   60 requests/min per IP → 429, if the plan offers rate-limit rules; otherwise
   keep Attack Challenge Mode ready for an incident. Hobby has no overage
   billing — abuse means a paused project, not a bill.
6. **Vercel function region** (backend → Settings → Functions): `fra1`, next to
   Neon (Frankfurt). Today the function runs in `iad1`, so every query crosses
   the Atlantic.
7. **Neon read-only role** (SQL editor): a login role with `SELECT` only and
   `ALTER ROLE … SET statement_timeout = '5s'`; use its *pooled* URL as Vercel's
   `DATABASE_URL`. The owner role stays local for `publish.py` only. Also run
   `ALTER DEFAULT PRIVILEGES FOR ROLE neondb_owner IN SCHEMA public GRANT SELECT ON TABLES TO <role>`:
   `GRANT … ON ALL TABLES` covers only existing tables, so without it a later
   migration's table (e.g. `road_segments`) is unreadable. Full SQL:
   `backend/scripts/release_rehearsal.sh` step 3.
8. After DNS (R1.4): `ALLOWED_ORIGINS=https://simaut.hu` only; check that Vercel
   preview deployments are protected or disabled (`git.deploymentEnabled`).
9. Local hygiene: `chmod 600 .env`; reinstall the shared `.venv` from
   `backend/pyproject.toml` when no session is running (it still has
   strawberry-graphql 0.287, starlette 0.50, PyJWT 2.13 with known advisories;
   the deploy set resolves to fixed versions).
