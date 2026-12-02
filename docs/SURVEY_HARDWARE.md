# Own survey hardware mounted outside the car (T-115)

*Research 2026-12-02 (Codex, web sources; prices are Nov/Dec 2026 listings, before
tax and shipping). The owner's idea: besides the phone app, a device mounted at the
front of the car. The phone kit itself is in [IMAGERY_SOURCES.md](IMAGERY_SOURCES.md#own-capture--community-the-target-t-110).
Not legal advice.*

## Owner decision (2026-12-02): two tiers, the phone is the brain

1. **Tier 1, entry package: the volunteer's own phone, no images.** It records
   GPS position, speed, course (travel direction) and acceleration: potholes and
   roughness as the car drives over them. No camera means no bystanders in the
   data, so GDPR covers only the volunteer's own trip, under their consent.
   Spec: [PHONE_SURVEY.md](PHONE_SURVEY.md) (T-116).
2. **Tier 2: the same phone plus ONE small camera at the front of the car,
   linked over Bluetooth.** The phone stays the brain: GPS, IMU, the distance
   trigger and the travel direction. The camera is the eye (T-117).
   - **Bluetooth is too slow to carry the photos.** BLE moves about 1 Mbit/s at
     best. One frame every 10 m at 90 km/h is 2.5 frames/s, about 0.9 Mbit/s even
     at 600×400.
   - So Bluetooth (BLE) carries the **control**: trigger, frame id, clock sync.
     The **images** go to the camera's own storage and reach the phone later over
     Wi-Fi, or straight to the upload.
   - Action cameras work this way (e.g. GoPro: BLE control plus Wi-Fi media).
     So would a DIY ESP32-S3 camera.

The concepts below are the research behind this. The dual-view box and the laser
profiler stay as later options.

### Tier-2 camera: an off-the-shelf action camera, not a DIY ESP32 (T-118)

*Checked 2026-12-02 in the owner's Chrome. Prices are from arukereso.hu, lowest offer
that day.* What matters is an **official control protocol** the phone can use, more
than the image quality.

| Camera | Price | Control from the phone | Position / time in the files | Verdict |
|---|---|---|---|---|
| **DJI Osmo Action 4** (5 Pro, 6, Osmo 360 also work) | from **74,990 Ft** (Action 4 Standard Combo); 5 Pro from 124,990 Ft; 6 from 152,990 Ft | **Official DJI R SDK protocol over BLE.** DJI's own open-source demo ([dji-sdk/Osmo-GPS-Controller-Demo](https://github.com/dji-sdk/Osmo-GPS-Controller-Demo)) connects, starts/stops recording, switches mode, reads status and **pushes GPS at up to 10 Hz into the camera**. Community TypeScript library [node-osmo](https://github.com/datagutt/node-osmo) (MIT, Action 3/4/5, Pocket 3) adds settings and Wi-Fi setup | the GPS the phone pushes ends up in the recording | **first choice**: cheap, Chinese, waterproof without a housing, magnetic quick-release, and the phone becomes its GPS remote, exactly "phone = brain" |
| **GoPro HERO13 / HERO11 Mini / LIT HERO** | HERO13 from 142,999 Ft; HERO11 Mini from 68,575 Ft; LIT HERO from 67,950 Ft | **Open GoPro** ([docs](https://gopro.github.io/OpenGoPro/)): official, MIT. BLE for control; Wi-Fi/USB HTTP for media download; USB power runs it indefinitely. Supported: HERO9–13, HERO11 Mini, LIT HERO, MAX 2 | the camera writes its own GPS + IMU (GPMF metadata) on models with GPS; **HERO12 has no GPS** | best-documented fallback; American brand, dearer |
| Insta360 (Ace Pro, X series) | — | official SDK only after a business application + NDA; the public iOS SDK covers the 360 models (X3–X5), **not the Ace Pro** | — | not for us now |
| Cheap no-name (SJCAM, Akaso …) | ~20–40k Ft | **no official API**, only reverse-engineered Wi-Fi HTTP (Novatek `cmd=…`, Ambarella JSON on TCP 7878); model-dependent and fragile | — | avoid |

**Consequence for the app.** **iPhone Safari has no Web Bluetooth**, so a web page
(the tier-1 PWA) cannot talk to the camera. Tier 2 needs one of two things:
- a small **native iOS app** (Core Bluetooth). It can reuse the protocol logic of the DJI demo or of Open GoPro;
- **or no link at all for the first test:** the camera records video on its own, the phone records the tier-1 trace, and we match them by time afterwards. Clocks are synced once with a visible cue.

**Budget options.** The owner said 70k Ft is too much (checked 2026-12-02).
- **Used market (hardverapro.hu) is barely cheaper:** an Osmo Action 3 is 60,000 Ft, a GoPro HERO 8 is 60–72k Ft, and HERO 8 is not Open GoPro.

| Option | Cost | Link to the phone | Image quality | Note |
|---|---|---|---|---|
| **A spare old smartphone at the front** | **0 Ft** + case/mount ~5–10k Ft | **none needed**: it runs our web page in a "camera mode" with its own GPS and clock, and frames are paired with the main phone by time | best per forint (real phone camera, fast exposure in daylight) | first choice if a spare phone exists; watch heat, rain and a secure mount |
| SJCAM SJ4000 Air / WiFi | 18,780 / 21,580 Ft | no BLE; SJ4000 WiFi has a reverse-engineered Wi-Fi HTTP API ([Zsub/SJCam-API](https://github.com/Zsub/SJCam-API)). An HTTPS web page cannot call the camera's plain-HTTP API (mixed content) | Full HD, waterproof case included | no-link mode: video on SD, synced by time afterwards |
| DIY ESP32-S3 + OV5640 module | ~4,850–5,650 Ft at HESTORE (in stock in HU), + case + power | BLE 5 + Wi-Fi + microSD, our own firmware, full control | 1/4" 5 MP rolling shutter: **untested at road speed** | cheapest with a real link; BLE from an iPhone still needs a native app |

**Recommendation on a budget:**
1. **Pilot:** a spare phone at the front, with no Bluetooth needed.
2. **Without a spare phone:** an SJ4000 in no-link mode, or the 5k Ft ESP32-S3 as an experiment.
3. **Later:** the DJI Osmo Action stays the clean "phone = brain" option once it is worth the money.

**SJCAM SJ4000 with our own firmware (T-119, 2026-12-02).** The owner likes both the
spare-phone idea and an SJ4000 running our own software.
- **"SJ4000" is several different cameras.** Check the board before buying, because the product name proves nothing:
  - The current **SJ4000 Air** (18,780 Ft): Allwinner V3 SoC, GC4653 sensor, ST7789V display, modified Android 4.4.
  - Older SJ4000 / SJ4000 WiFi units: Novatek NT9665X, a different firmware format.
- **Custom firmware exists for the Air:** [keowu/sjcam "Lelouch"](https://github.com/keowu/sjcam) (2026). It replaces the camera's main program (`sdv`) and supports:
  - camera preview;
  - Wi-Fi hotspot control;
  - **Wi-Fi station mode**, so the camera could join the phone's hotspot;
  - its own UI on the 320×240 screen.
  - **Flashing:** with LiveSuit over USB, or through the camera's unauthenticated OTA upload (CVE-2026-52656).
  - **Risk:** a bad image can brick the camera.
  - **Licence:** the project has **no licence** and links against proprietary SJCAM/Allwinner libraries. So it is fine as a guide for our own cameras, but we may not copy its code into this repo or ship it to volunteers.
  - Still capture on command is not listed. Only preview frames are, which would need more reversing.
- **Even without custom firmware the stock Air can be controlled over its Wi-Fi.** The proprietary SJCAM Zone protocol (TCP 6666) is reverse-engineered: a Python client can take photos, start and stop recording, and list or download files. A native phone app (not a web page) could use it.
- **Bluetooth:** the research mentions only Wi-Fi.
- **How to buy the right unit** (from the research article):
  - SJCAM moved from Novatek to Allwinner in 2019, on models named **"Air"**.
  - The researched board's firmware file is `ZC_X3_ST7789VIPS_GC4653_4G_WIFIXR819_…img`: ST7789V IPS display, GC4653 sensor, XR819 Wi-Fi, Allwinner V3 SoC (under the battery).
  - In China, ask for **全志V3方案** (Allwinner V3). Avoid **联咏** (Novatek).
  - The author bought **two**: one to flash, one as a spare, because a bad image can brick a unit.
  - SJCAM China support (live chat, 8:00–17:00 Beijing time) sent him the official **recovery firmware**; get it before flashing.
- **Where (owner in Shenzhen, 2026-12-02):**
  - Huaqiangbei (华强北) electronics markets, Futian.
  - Taobao/Tmall or JD SJCAM stores, about **¥235–269** (~12–14k Ft).
  - The SJCAM office (Bantian, Longgang) is not a shop.
- **Suggested path:**
  1. Buy one SJ4000 Air and confirm the chipset.
  2. Test image quality at speed, with video and photo modes on stock firmware.
  3. Try the Wi-Fi control from a laptop.
  4. Only if that falls short, our own firmware on that one unit.

**Open points (unverified).** Two DJI questions are still open:
- **Media download:** can the DJI protocol download media over Wi-Fi, or is it the SD card or USB after the drive?
- **Photo interval:** does it offer a photo interval or timelapse, or should frames be extracted from video by distance? For video, lock a fast shutter (Pro mode) against motion blur.

## Short answer

- **First own device: a dual-view camera box (~€800).** It has one forward camera
  like our Street View frames, one downward camera for crack/patch detail, and IMU
  plus GNSS, all time-synchronised. The GNSS course gives the travel direction of
  every frame, which is what per-side quality needs ([ROAD_SIDES.md](ROAD_SIDES.md)).
- **An outside mount alone does not measure roughness (IRI).** Body or wheel
  accelerometers measure how the *car* responds. A Raspberry Pi vibration box
  (~€140 of parts) matched a reference profiler about as well as a phone did
  (R² 0.78–0.82, [Iowa report](https://www.intrans.iastate.edu/wp-content/uploads/2023/12/smartphone-based_road_performance_data_collection_tool_t2.pdf)).
  So it adds little over the phone for roughness.
- **Real roughness needs an inertial profiler.** That means a fast laser height
  sensor and an accelerometer on one rigid beam (ASTM E950 principle), at
  ~€2,000–2,700 in parts and months of work. Hobby rangefinders are too coarse:
  TFmini-S ±60 mm, VL53L4CD ±8 %, and ultrasonic sensors at 7 Hz. An industrial
  laser such as Micro-Epsilon optoNCDT 1220 (2 kHz, from ~€470) is the realistic
  candidate.
- **Volunteers get the phone kit**, or a light camera on a quick-release mount.
  Beams, knuckle sensors and bolted brackets stay on a project car.

## Concepts

| Concept | Parts (EUR) | Measures | Effort | Mounting / legal risk |
|---|---|---|---|---|
| Volunteer kit | phone 0, mount 35, power 25, misc 10 → **~70** | Street-View-like images, phone vibration | days | lowest |
| **Dual-view box** | Pi 5 125, 2× Pi Global Shutter camera 120, lenses 80, u-blox M9N + antenna 100, IMU/MCU 50, storage 50, 12 V power 50, IP66 case + cables 100, mount + safety restraint 100 → **~775** | forward + downward images, vibration, GNSS course | weeks | moderate, depends on the car |
| Front inertial profiler | industrial laser 800–1,500, Pi 125, ADXL355 150, GNSS 100, acquisition 100, wheel encoder 250, beam 300, case/power 150 → **~2,000–2,700** | longitudinal profile → IRI, after validation | months | highest |

## Key engineering facts

**Cameras**
- At 50–90 km/h the road moves 14–25 mm in 1 ms. Detail shots need exposures of about 200 µs and enough light.
- A global shutter avoids row skew. Pi Global Shutter: 1456×1088, up to 60 Hz, exposure down to 30 µs.
- A 3 m wide footprint at 600 px is 5 mm/pixel. Keep the native resolution for cracks.
- Matching our model: the forward camera at pitch about −20°, heading along the road. Matching the pitch alone does not prove the domain matches, so validate as in [IMAGERY_SOURCES.md](IMAGERY_SOURCES.md#before-any-mapillary-score-reaches-the-map).
- Start in daylight. Night needs synchronised LED strobes, because the Pi camera has an IR-cut filter. Fit a hood and a replaceable window; later add cleaning.

**GNSS**
- **Accuracy:** a phone is about 4.9 m, u-blox M9N 1.5–2 m CEP, F9P RTK about 1 cm.
- **Travel direction:** the course comes from motion and is unreliable near standstill.
- **RTK in Hungary:** GNSSnet.hu sells NTRIP. Its linked tariff is about €33 to register, €98 for 30 survey days or €407 a year, plus VAT and mobile data. An F9P starter kit is about €211. Needed only for lane assignment.

**Timing and power**
- **Timing:** GNSS PPS → MCU timer → camera trigger. Timestamp IMU data-ready events, not their USB arrival. Target under 1 ms uncertainty.
- **Power:** an automotive 12 V converter with fuse, reverse-polarity and load-dump protection.
- **Enclosure:** IP66/67. Watch the Pi's 0–70 °C range in winter.

**Compute.** Pi 5 is enough as the logger. Jetson Orin Nano (~€366) only if onboard
inference is ever needed. An ESP32 can serve as the timing/IMU co-processor.

## Mounting and law (Hungary)

- **Mount options:**
  - **Tow-eye adapter:** the stiffest; needs the car-specific thread and an anti-rotation restraint.
  - **Plate frame:** convenient, but the plastic flexes and it risks covering the plate.
  - **Bumper or grille clamp, magnets, vacuum mounts:** quick, but the stiffness varies. Always add an independent safety restraint.
- **Rules to respect:**
  - The number plate must stay readable and uncovered: KRESZ §5(5).
  - No injury-causing projections: 6/1990 KöHÉM §9(2).
  - Lights must stay clear: §37.
  - No confusing markings near the plate: §97.
  - UNECE R26 covers external projections.
- **Open questions:**
  - Whether a bolted bracket counts as an *alteration* that needs an inspection (5/1990 KöHÉM) is unverified. Ask for a classification with the actual drawing and car.
  - Insurance cover for a detached device is unverified. Ask the insurer.
- **Privacy:** GDPR as for the phone. Blur before storing durably ([IMAGERY_SOURCES.md](IMAGERY_SOURCES.md)).

## Proposed test plan (before spending more)

1. **Bench.** Check exposure, timestamps, dropped frames, mount vibration and sealing.
2. **Paired drives.** Phone and box record together, in both directions, on a mixed 20–50 km loop, several times.
3. **Blind comparison.** Compare the usable-frame rate, how visible defects are, the RQI error on held-out frames, and repeatability. Build further only with a pre-agreed gain, e.g. +10 percentage points of usable frames or −20 % error.

## Prior art

- **[ARRB Hawkeye 1000](https://arrbsystems.com/wp-content/uploads/2023/09/PB_H1000.pdf):** a detachable profiling beam with lasers, accelerometers and an encoder.
- **[StreetScan](https://www.countyofessex.ca/news/posts/vehicle-mounted-technology-used-to-assess-essex-county-roads/):** roof and rear-bumper cameras on a hatchback.
- **[Pavemetrics LCMS](https://www.pavemetrics.com/wp-content/uploads/2026/01/LCMS_Texture.pdf):** laser and camera profilers for highway-speed texture.
- **[BME](https://www.isprs.org/proceedings/XXXVII/congress/5_pdf/156.pdf):** a downward camera with a projected laser; Hungarian precedent.
- **Phone systems:** Roadroid, RoadBotics, Vialytics, Vaisala, and the open-source [RoadLab Pro](https://github.com/WorldBank-Transport/RoadLab-Pro).
