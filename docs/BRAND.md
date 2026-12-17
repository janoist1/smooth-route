# Simaút visual identity

**Live identity: "Kék tábla 2.0"** (T-151, owner's pick 2026-12-16). It carries the
T6 blue information-sign logo forward and turns it into one system for every public
surface. Values: [brand/palette.json](../brand/palette.json); runtime tokens:
[frontend/src/styles/tokens.css](../frontend/src/styles/tokens.css) and
[frontend/src/modules/ui/brand.ts](../frontend/src/modules/ui/brand.ts) (a Vitest
fails if they drift from palette.json). Logo sources: [brand/t6/](../brand/t6/)
(`build.py`). Hungarian copy: [brand/copy.md](../brand/copy.md). Earlier rounds:
[brand/archive/](../brand/archive/) (round 3 = the Országút / Aszfalt / Kockakő
proposals; the T-151 concept boards live in a private design canvas linked on the
T-151 card).

## Positioning

Simaút is a free, independent, non-commercial map that makes the condition of
Hungarian roads visible so people can look for a smoother alternative before
setting off. Many roads remain damaged, while new roads and repairs also deserve
to be seen. Start with practical help: show the estimated condition of the roads
already analysed, with the image date and uncertainty in view. Build awareness
from that evidence: potholes can damage a car immediately, repeated impacts cause
wear, and both a deflected wheel and an evasive manoeuvre can create danger. The
longer-term ambition is to show where roads improve or deteriorate, on which
stretches and how quickly; the read-only public site does not yet show trends.
.

Three brand values:

- **Useful first.** Help someone compare the visible roads and look for a smoother
  option today. Lead with the map and a clear next action.
- **Honest evidence.** Name damage as plainly as improvement. Show what a rating
  estimates, when the image was taken and where knowledge runs out.
- **Constructive attention.** Make road conditions a shared, visible concern.
  Invite interest in change without anger, blame or an official posture.

## The one rule: colour on the map is data

Every coloured line on the map means road quality, and nothing else is drawn in
those colours. The brand owns blue; quality owns teal-green → red; the route owns
violet. Three families, never mixed:

| Family | Colours | Where |
|---|---|---|
| Brand | blue `#0b63c5`, strong `#084c99`, tint `#e8f1fc` | logo, primary buttons, active nav, links, focus ring |
| Road quality | only from [shared/rqi_scale.json](../shared/rqi_scale.json): Kiváló `#0f6b5c`, Jó `#2fae8f`, Közepes `#e0a400`, Rossz `#e8632b`, Nagyon rossz `#b3172c`, Nincs adat `#848882` (dashed) | segment lines, grid cells, badges, legend, route quality bars |
| Route | violet `#6d28d9` (selected), `#a78bfa` (alternatives) | a wide band drawn *under* the quality-coloured segments: the band says "your route", the colours on it say "how good" |

Rules:

- Never hard-code a level colour, level or threshold: `getRQIColor`, `RQI_LEVELS`,
  `RQI_MODEL_LEVELS`, `rqiTextColor` (modules/ui). Changing the scale colours is a
  `shared/rqi_scale.json` edit + `scripts/sync_rqi_scale.py`
  ([shared/README.md](../shared/README.md)).
- The brand blue and the route violet must stay distinct from every level:
  `.venv/bin/python brand/check_palettes.py` gates all level pairs and brand/route
  vs each level (Machado CVD simulation, dE76; normal ≥ 20, deutan/protan ≥ 12).
  Measured 2026-12-16: levels 27.3 / 18.4 / 17.4; brand and route ≥ 60.
- Segment lines keep the dark casing `#15202b` (teal-green and amber are under 3:1
  on a light map); the selected segment gets a white halo.
- A badge's text colour is `rqiTextColor(levelColour)`: near-black on Jó, Közepes
  and Rossz, white on Kiváló and Nagyon rossz (all ≥ 4.5:1).
- Why Kiváló/Jó changed from blue: with a blue brand, a blue line could mean the
  brand, the route or a good road (audit, T-151). Green-to-red alone is not
  colour-blind-safe; the teal keeps a blue component and a clear lightness step,
  which is why the checker passes.

## Colour tokens (UI)

| Token | Hex | Use | Contrast |
|---|---|---|---|
| `--sr-brand` | `#0b63c5` | primary button, active nav, links | white on it 5.8:1; on white 5.8:1 |
| `--sr-brand-strong` | `#084c99` | hover / pressed | on tint 7.4:1 |
| `--sr-brand-tint` | `#e8f1fc` | selected rows, hover, focus glow | — |
| `--sr-ink` | `#15202b` | text | 15.4:1 on white |
| `--sr-muted` | `#5b6672` | secondary text, labels | 5.9:1 on white, 5.5:1 on canvas |
| `--sr-subtle` | `#6b7683` | placeholders only | 4.6:1 |
| `--sr-canvas` | `#f5f7fa` | page background, stat tiles | — |
| `--sr-surface` | `#ffffff` | panels, cards | — |
| `--sr-border` / `-strong` | `#dde2e8` / `#c5cdd6` | dividers / inputs, secondary buttons | — |
| `--sr-danger` / `-tint` | `#b42318` / `#fdecea` | errors | 6.6:1 on white |
| `--sr-night*` | `#0f1720` `#18222d` `#e8edf2` `#9aa7b4` `#2a3642` | dark surfaces (logo on dark, OG image) | muted 6.6:1 |
| `--sr-route` / `-alt` | `#6d28d9` / `#a78bfa` | route band (map only) | — |

The UI is light-first: white panels float over the map whatever base map is
chosen. The default base map is the light (greyscale) one, so the quality colours
read best; dark, satellite and OSM remain in the layers menu.

## Typography

| Role | Font | Size / weight |
|---|---|---|
| Wordmark | Archivo 720, outlined in the SVG logos | — |
| Display: page titles, panel and card titles | Archivo Variable | 36 / 22 / 17 px, 700 |
| UI and body text | Inter Variable | 15 px UI, 16–17 px reading text (line-height 1.5), 13 px secondary, 12 px captions (minimum) |
| Inputs | Inter | 16 px (no iOS zoom) |

Both fonts are self-hosted (`@fontsource-variable/inter`, `@fontsource-variable/archivo`,
latin + latin-ext subsets, SIL OFL 1.1): no request to a third-party font host.
Sentence case everywhere: no tracked capitals, no Title Case ("Útvonal keresése",
not "Útvonal Mutatása").

## Logo and icons

- Lockup: the T6 blue sign mark + "Simaút" wordmark. `logo-light.svg` on light
  surfaces (the top bar), `logo-dark.svg` on dark (OG image). Below 144 px width use
  the mark alone (`mark.svg`), e.g. the phone top bar.
- Clear space ≥ ¼ of the mark's height; minimum mark 16 px. Never recolour the
  mark, put it on a sign-shaped board, add arrows, route numbers or authority
  wording.
- Favicon `favicon.svg` + PNG 32; apple-touch-icon PNG 180; manifest PNG 192/512
  and a maskable 512 (mark on a full blue field). Rasterised, with the 1200×630 OG image, by
  `cd frontend && node scripts/build-brand-assets.mjs` (Playwright headless shell;
  road colours read from shared/rqi_scale.json) into `frontend/public/`.
- UI icons: lucide, 2 px stroke, rounded, 20 px in controls (18 in dense cards),
  `currentColor`. No emoji in the UI.

## Components and layout

Shared classes in `tokens.css`: `.sr-panel`, `.sr-title`, `.sr-btn`
(`--primary`, `--block`), `.sr-icon-btn`, `.sr-field` + `.sr-input`, `.sr-badge`,
`.sr-chip`, `.sr-stat`, `.sr-alert`. Radii 6 / 10 / 14 px; spacing 4-pt scale;
touch targets ≥ 44 px; one focus style (2 px brand outline, 2 px offset).

Map layout (desktop ≥ 601 px):

- **Top bar** (top-left): logo + `Térkép` / `Rólunk`. The page is called Rólunk
  everywhere (nav, heading, URL `/rolunk`).
- **Route planner** under the top bar on the left; alternatives as cards with a
  quality bar, the smoother first.
- **Detail cards** (segment, frame, Közút line) on the right.
- **Map controls** in one column bottom-right: zoom, layers (base map + overlays).
- **Legend**: one compact strip bottom-left, all five levels + Nincs adat; the
  confidence explanation opens on demand.

Phone (≤ 600 px, designed at 390 px): top bar = mark + route button + Rólunk;
planner opens as a full-width sheet under it; detail cards are bottom sheets with
a close button; controls stay bottom-right above the legend toggle; nothing covers
the zoom buttons.

States: a skeleton/progress strip while road data loads; an error card with
"Újrapróbálás" when the API fails; an empty-area hint when the view has no data;
a branded 404 page ("Ilyen oldal nincs." + back to the map).

## Public wording

Owner rules (2026-12-17). They apply to every public surface (map, cards,
planner, Rólunk, meta/OG text); admin and research views may differ.

**Image source**
- Never say we analyse Google images. At most "fotófelvételek alapján" or
  "utcaképfelvételek alapján". Do not claim we capture the images ourselves.
- A Street View link may stay, but only as an optional look at the place, never
  as our input: a small secondary text link, "Helyszín megtekintése a Google
  Térképen" (`PLACE_LINK_LABEL`). "Felvétel megnyitása" (it implies our analysed
  frame) and the live image preview are admin-only.
- Do not show analysed frame thumbnails publicly.

**Simple**
- One map, one legend, the planner. No public layer switches (Közút overlay,
  photo overlays, base-map picker, old-image dimming): the layers button is for
  admins and research users only.

**Acceptable to Magyar Közút** (they will see the site before we ask to use
their data publicly)
- Neutral and helpful: we complement the official road manager, we do not
  compete with it or imply its data or work is poor.
- No shaming: no "kátyútérkép", "rossz utak listája", "legrosszabb utak"
  wording. Prefer "gyengébb állapot", "figyelmet érdemlő szakaszok".
- No official-looking claims. Scores are AI estimates for information only:
  say "tájékoztató jellegű becslés" on the welcome card, the segment card, the
  route summary and in the Rólunk FAQ ("Hivatalos adat ez?" → no; the road
  manager is authoritative).
- Never name Közút data on public pages.

We estimate; we do not survey. Show the capture date and the confidence.

## Posters and billboards

The [research §9 Legal limits](research/hu-road-visuals.md#9-legal-limits) and
[476/2024 Korm., §7(1)(f)](https://njt.jog.gov.hu/jogszabaly/2024-476-20-22)
prohibit advertising devices from containing road signs, confusable graphics,
inscriptions or lights, or colours identical or similar to those used in road
signalling. For posters/billboards covered by the decree, **do not lift any of
these digital treatments directly into outdoor advertising**: green/blue panels,
yellow paint, chevrons and even neutral marking treatments need a separate
placement-specific review. Use a separately reviewed text-led outdoor treatment;
removing a sign border or changing a hex slightly does not establish compliance.
This constraint applies to all three proposals, including the chosen one.

## Voice

- **Lead with something useful.** Use informal singular Hungarian, short sentences
  and concrete verbs: look, compare, choose. The public action is opening the map;
  choosing an alternative means comparing the visible roads yourself until route
  planning ships. A small wordplay may support an invitation, never a data claim.
- **Name the cost calmly.** Say that a pothole can damage a tyre or rim, repeated
  jolts wear the suspension, and a deflected car or sudden swerve creates risk.
  Use possibility, not inevitable damage or fear. Never promise safe driving,
  damage prevention, pothole-free roads or the smoothest possible route.
- **Complement, do not compete.** Help people choose a comfortable route; we
  sit beside the official road manager, not against it. Show repairs as clearly
  as deterioration. No accusations, political targets, outrage, shaming or
  claims to speak for everyone (see [Public wording](#public-wording)).
- **Sound like a helpful independent project.** No police, watchdog, authority,
  inspection certificate or bureaucratic language. Explain the estimate plainly;
  do not dress it up as an official road survey.
- **Keep evidence and confidence separate.** A rating estimates the surface
  visible on the image date, not today's verified condition. The probability of
  a bad road is not the probability that a grade is correct. Do not invent a
  confidence percentage or turn evaluation metrics into one. Numerical accuracy
  claims must match the current official evaluation; the copy kit avoids them.
  Acknowledge the present Budapest weakness and missing coverage when relevant.
- **Keep the present separate from the ambition.** Follow the publication rules
  in [LAUNCH.md](LAUNCH.md). Do not advertise automatic smoother-route selection,
  public analysis jobs or a working trend view on the read-only site. Trend copy
  is explicitly marked coming soon; future taglines are held until it ships.
- **Keep imagery wording neutral.** Describe the source as street-level imagery
  in product prose. This wording does not replace required source attribution
  on the map or imagery.

The [Hungarian copy kit](../brand/copy.md) is the source for hero and tagline
wording; the preview repeats those strings for review. The phone scenes are
illustrative, with no live map or data.
