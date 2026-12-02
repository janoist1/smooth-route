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

## Platform: PWA first, native only if the pilot demands it

The first recorder is a page in our existing frontend (`/survey`): no app store,
running on the owner's phone today. The phone sits in a **fixed mount** with the
screen on (Screen Wake Lock).

| | PWA (pilot) | Native app (later, if needed) |
|---|---|---|
| Build | days, reuses the frontend | weeks, app stores or sideloading |
| Sensors | `DeviceMotionEvent` + Geolocation `watchPosition` | CoreMotion / SensorManager, higher rates |
| Screen off / background | **stops recording** | can continue |
| iOS | motion needs a permission tap | normal permissions |

Browser sampling rates vary by device. **Measure the real rate on the pilot
phones.** The literature uses 50–100 Hz for potholes and about 100 Hz for
roughness ([IMAGERY_SOURCES.md](IMAGERY_SOURCES.md#own-capture--community-the-target-t-110)).
Go native only if the PWA gives clearly under ~50 Hz, or volunteers need the screen off.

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

**Size:** about 60 Hz × 7 floats ≈ 1.7 kB/s raw, i.e. ~6 MB per hour, much less
compressed. The session is stored on the phone (IndexedDB) and uploaded after the
drive. The upload resumes after a break.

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
