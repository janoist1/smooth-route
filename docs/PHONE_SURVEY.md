# Phone sensor survey: tier 1, no images (T-116)

*Spec 2026-12-02. Owner decision: the entry package is the volunteer's own phone,
recording GPS, speed, course and acceleration, and **no images**. Tier 2 adds one
front camera to the same phone ([SURVEY_HARDWARE.md](SURVEY_HARDWARE.md)).*

## What it gives us

- **Pothole events:** a sharp vertical jolt at a GPS position, with the
  **travel direction** known from the course. So it is per side of the road. Street
  View cannot give us that ([ROAD_SIDES.md](ROAD_SIDES.md)).
- **Ride roughness per ~50 m and direction:** how much the car shakes. It is an
  objective signal independent of the image model and of the subjective labels.
  It is **not IRI** until it is calibrated against a profiler or the Közút section
  data ([IMAGERY_SOURCES.md](IMAGERY_SOURCES.md#official-road-condition-data-magyar-közút)).
- **Coverage where Street View is old or missing.**

## Platform: a native phone app (owner, 2026-12-02); the PWA is the first test bed

**The product is a native phone app** for both tiers. The owner said "a phone app,
that's basic". A native app records with the screen off, reads the sensors at
higher rates, and is the only way to talk to a tier-2 camera, because iPhone
Safari has no Web Bluetooth and an HTTPS page cannot reach a camera's plain-HTTP
Wi-Fi API.

The owner-only web page `/survey` (T-116, merged 2026-12-02) is the **test bed**.
It gives real data and the session file format before the app exists. The
processing pipeline will read the same file from both.

| | `/survey` web page (test bed) | Native app (product) |
|---|---|---|
| Build | done | weeks; TestFlight / sideloading first |
| Sensors | `DeviceMotionEvent` + Geolocation `watchPosition` | CoreMotion / SensorManager, higher rates |
| Screen off / background | **stops recording** | continues |
| Tier-2 camera | not possible | BLE / Wi-Fi control |

Browser sampling rates vary by device, so **measure the real rate on the
owner's iPhone with `/survey`.** The literature uses 50–100 Hz for potholes and
about 100 Hz for roughness
([IMAGERY_SOURCES.md](IMAGERY_SOURCES.md#own-capture--community-the-target-t-110)).

## What the phone records

**Session header:**
- device model, OS, browser, app version;
- mount description (dashboard or windscreen, portrait or landscape);
- vehicle (free text), start time;
- the measured sensor rate.

**GPS stream (~1 Hz):**
- timestamp, lat, lon;
- accuracy (m), speed (m/s), course (deg);
- altitude if given.

**Motion stream (native rate):**
- timestamp;
- `accelerationIncludingGravity` x/y/z;
- `rotationRate` α/β/γ;
- the reported `interval`.

**Size:** about 60 Hz × 7 floats ≈ 1.7 kB/s as binary numbers, i.e. ~6 MB per hour;
JSON is larger and gzip reduces it considerably. The pilot stores sessions on the
phone (IndexedDB) and exports files after the drive. Upload and resumable upload
are future work; the recorder makes no upload requests.

## Session file format

The owner-only `/survey` page runs in Safari on the iPhone over **HTTPS** (a plain
HTTP LAN address is not a secure context). Sign in as the owner, fix the phone in
its mount, leave Safari in the foreground with the screen on, consent to local
recording, and tap the start button. Accept motion and location permissions. GPS
uses high accuracy and retains at most one fix per second; motion retains every
native event without resampling or gravity removal. There is no camera access.
Wake Lock is requested during that tap and again when the page becomes visible;
unsupported or rejected Wake Lock produces a reminder to keep the screen on.

Each export is one JSON object (UTF-8), optionally gzip-compressed with the browser's
`CompressionStream`. Filenames are `simaut-survey-<start>.json[.gz]`, with ISO start
time punctuation made filesystem-safe. Version 1 has this shape:

```json
{
  "format": "simaut-phone-survey",
  "version": 1,
  "header": {
    "id": "uuid",
    "startTime": "2026-12-02T09:00:00.000Z",
    "startEpochMs": 1796202000000,
    "userAgent": "browser user agent",
    "platform": { "platform": "iPhone", "language": "hu-HU", "maxTouchPoints": 5 },
    "screenOrientation": { "type": "portrait-primary", "angle": 0 },
    "measuredRateHz": 60,
    "appVersion": "0.0.0",
    "mount": "windscreen, portrait",
    "vehicle": "optional owner description",
    "status": "completed",
    "durationMs": 1000
  },
  "gps": {
    "columns": ["t_ms", "latitude", "longitude", "accuracy_m", "speed_m_s", "course_deg", "altitude_m"],
    "rows": [[100, 47.5, 19.05, 8, 10, 90, 110]]
  },
  "motion": {
    "columns": ["t_ms", "accel_gravity_x_m_s2", "accel_gravity_y_m_s2", "accel_gravity_z_m_s2", "rotation_alpha_deg_s", "rotation_beta_deg_s", "rotation_gamma_deg_s", "interval_ms"],
    "rows": [[100, 0.1, 0.2, 9.81, 0, 0, 0, 16.67]]
  },
  "events": [{ "t": 1000, "type": "stop" }]
}
```

`t_ms` and event `t` are milliseconds since session start. Motion uses the event's
monotonic timestamp (legacy epoch timestamps are normalized); GPS uses the fix's
epoch timestamp relative to `startEpochMs`. Lifecycle events use `performance.now()`.
Decimals are retained to microsecond precision for motion timestamps. Missing or
non-finite optional sensor values are `null`; zero speed/course/acceleration remain
zero. The measured header rate is `(sample count - 1) / (last - first timestamp)`
in seconds, including gaps. The live rate uses only the last five seconds. The
browser does not expose a reliable device model: the unmodified user agent and
platform hints are recorded instead. Unsupported orientation fields are `null`.
`appVersion` defaults to the package version; a build can supply `VITE_APP_VERSION`.
Mount and vehicle are optional free text. `status` is `completed` or `interrupted`;
`durationMs` is the final duration or the last durable checkpoint after a reload.

Events are append-only. A `gap` has `t`, `reason` (`hidden`, `gps-error`, or
`storage-error`) and, for GPS errors, the browser's numeric `code`. A `resume` has
`t` and reason `visible` or `gps-fix`; `stop` marks the recorder's explicit end.
Repeated GPS errors each count as a gap. A crash may leave an open gap or no stop
event. Background gaps cannot guarantee that the browser delivered either boundary.
Distance in the live display is a rough sum of great-circle GPS distances, reset
across gaps; it includes GPS drift and does not filter the exported raw fixes.

The recorder commits chunks and session checkpoints atomically about every two
seconds, and flushes on stop/visibility loss. Only the current chunk and a five
second timestamp window stay in recording memory; a stalled store stops recording
at a bounded buffer limit. Reload recovery marks unfinished sessions `interrupted`;
previously committed chunks remain exportable, with up to the last write window
potentially lost. The session list shows the approximate uncompressed chunk size.
The browser can evict local data, and clearing site data deletes trips, so export
important trips. Export assembles a trip in memory. Preparation and sharing are
separate taps to retain iOS user activation; file sharing is offered when
`navigator.canShare({files})` permits it, with a download link always available.
Deletion requires confirmation and removes the session and all its chunks.

This owner pilot exports the **complete raw trace**. Start/end privacy trimming,
server processing, retention and aggregated publishing below are requirements for
the future volunteer/upload flow, not features of this local recorder. The page
explicitly discloses the complete trace before consent and export.

## Processing (server or offline, not on the phone)

1. **Orientation.** Low-pass the acceleration to get the gravity direction, then
   project onto it. That gives the **vertical** acceleration whatever the mount
   angle. Re-estimate per window, because the phone may shift.
2. **Clean.** Drop samples below ~15 km/h (stops, junctions, parking) and GPS
   fixes with poor accuracy (> 15 m). Use time to interpolate a position for every
   motion sample.
3. **Pothole events.** Peaks of vertical acceleration (and its jerk) above a
   threshold, de-duplicated within ~5 m. Each event has a position, a speed and a
   strength. Tune the thresholds on the pilot drives against what the driver
   noticed.
4. **Ride roughness.** RMS of band-passed vertical acceleration per ~50 m, with
   speed normalisation. Calibrate per vehicle and mount on repeated runs.
5. **Map matching.** Snap to our road segments with the existing `map_matching`.
   Course against the segment's drawing direction gives the **side** (fwd/bwd).
   The parked per-side plumbing (branch `codex/t111-road-sides`) can then hold
   real data.
6. **Aggregate per segment and side:** events per km, the roughness percentile,
   the number of passes and the number of distinct drivers. Confidence grows with
   passes.

## Privacy (GDPR)

No images, so no bystanders. The trace is still the **volunteer's personal data**
(where they drive and when). So:
- explicit consent;
- the volunteer can see and delete their trips;
- privacy zones that trim ~200 m around the start and end of each trip;
- raw traces kept only until processed;
- only **aggregated** values per segment are published, and only after several
  passes or drivers.

The upload endpoint needs login: the Clerk round-2 auth
([PUBLISH_PLAN.md](PUBLISH_PLAN.md)). The pilot runs locally and needs no public
endpoint.

## Pilot (when the owner is home)

1. **Recorder check:** drive with the phone in a fixed mount and look at the real
   sample rate, gaps and GPS accuracy.
2. **Repeatability:** drive one 20–50 km mixed loop 3× in each direction. The same
   segment should rank the same on every run.
3. **Against other signals:** compare with the image RQI per segment, and with
   Közút IRI if the section data arrives.
4. **Decide:** whether the PWA is enough or a native app is needed; then the
   volunteer flow (login, consent, upload, "your km on the map").

## Open questions

- **Owner's phone:** iPhone or Android? (iOS needs the motion permission tap;
  rates differ.)
- **Should a volunteer see their own pothole map right after the drive?** It is
  good motivation, but the processing would have to be fast.
