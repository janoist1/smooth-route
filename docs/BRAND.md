# Simaút visual identity

Round-two proposal for T-122, 2026-12-02. Based on the owner's
[mission](LAUNCH.md#0-mission-owner-2026-12-02). Open
[the offline comparison](../brand/preview.html) in a browser; it needs no server,
font downloads, scripts or network. Assets and colour tokens are in
[brand/](../brand/); Hungarian product copy lives in [copy.md](../brand/copy.md).
This proposal does not change the application.

## Positioning

Simaút is a free, independent, non-commercial map that makes the condition of
Hungarian roads visible so people can look for a smoother alternative before
setting off. Many roads remain damaged, while new roads and repairs also deserve
to be seen. Start with practical help: show the estimated condition of the roads
already analysed, with the image date and uncertainty in view. Build awareness
from that evidence: potholes can damage a car immediately, repeated impacts cause
wear, and both a deflected wheel and an evasive manoeuvre can create danger. The
longer-term ambition is to show where roads improve or deteriorate, on which
stretches and how quickly; the read-only public site does not yet show trends or
offer route planning.

Three brand values:

- **Useful first.** Help someone compare the visible roads and look for a smoother
  option today. Lead with the map and a clear next action.
- **Honest evidence.** Name damage as plainly as improvement. Show what a rating
  estimates, when the image was taken and where knowledge runs out.
- **Constructive attention.** Make road conditions a shared, visible concern.
  Invite interest in change without anger, blame or an official posture.

## Concepts and recommendation

1. **Smooth ribbon.** Still the clearest expression of choosing a smoother road:
   an S-shaped ribbon resolves a small kink into a calm curve and remains strong
   at 16 px. Against the expanded mission, it speaks mainly about the desired
   journey; it says little about observing the road or tracking change. Retain
   it as the strongest simpler alternative, rather than the lead recommendation.
2. **Open waypoint.** The angular, open road makes location legible without a
   conventional pin, so it supports finding the roads already analysed. Its
   inward turn is busy at small sizes, and the mission adds no reason to favour
   location over useful condition evidence. Neither change over time nor the
   smoother-choice promise is as clear as in the other road concepts.
3. **Acute route.** The bold ú and curved violet accent give the Hungarian name
   a distinctive local signature, with no authority or enforcement cues. That
   local connection suits a civic initiative, but a letter alone does not explain
   road condition or its direction of change. It remains a naming-led option
   that needs the most supporting copy.
4. **Road & outlook — recommended.** A calm road ribbon sits below a compact
   violet trace: it dips as well as rises, ending in a forward arrow. The road
   grounds the mark in practical travel; the trace adds observation and change,
   rather than danger or a promise of perfect roads. At 16 px the two gestures
   remain distinct; detailed interpretation belongs at larger sizes and in copy.
   The trace is an identity symbol, not a measured trend or a claim that roads
   always improve. It uses no quality colours, car silhouette or official seal.

**The recommendation changes from concept 1 to concept 4.** It carries both parts
of the mission while leaving actual condition evidence to the map. A logo may
express the ambition; any product statement about trends must still say that the
feature is coming soon until it is available. Concept 1 remains the fallback if
a single road gesture is preferred after testing.

All eight horizontal lockups use original, manually drawn geometric letter paths,
including the acute accent. They are independent of any installed font.

## Palette

The paired values below serve dark / light backgrounds respectively. The full
machine-readable roles are in [palette.json](../brand/palette.json).

| Role | Name | Hex |
|---|---|---|
| Primary | Mint / Forest | `#67E8BE` / `#12624D` |
| Secondary | Lilac / Iris | `#BDB1F6` / `#6553A4` |
| Canvas | Night / Paper | `#101C1E` / `#F6F4ED` |
| Icon tile / surface | Slate / Sage | `#1D3032` / `#E4EDE5` |
| Primary text | Chalk / Ink | `#EBF4EF` / `#142A29` |
| Secondary text | Mist / Stone | `#A7B8B4` / `#506763` |
| Decorative separators | Dark border / Light border | `#31484A` / `#D6DED6` |

Use ink text on mint actions; use chalk text on forest actions. Violet is a small
editorial accent, not another primary action colour. Use a solid neutral panel
behind branding over a busy map.

**Quality colours belong to data.** The canonical
[RQI scale](../shared/rqi_scale.json) is blue for better roads: Kiváló `#1f5fa8`,
Jó `#3d9ad6`, then Közepes `#e0a400`, Rossz `#e8632b`, Nagyon rossz `#b3172c`;
unknown is `#888`. Mint and violet distinguish the identity from both the blues
and the warm warning colours. Never colour a road by a brand token, decorate the
logo with the quality spectrum, or describe good roads as green. Preserve quality
labels alongside colour. The palette and preview contain reference snapshots;
runtime RQI must continue to use the canonical scale and its existing helpers.

## Typography

- **Display: Manrope**, 600 / 700. Short headings, generous line spacing; avoid
  all-capital sentences. Start at 32 px / 1.15 on phones.
- **Text: Source Sans 3**, 400 / 600. Body, controls and map labels; start at
  16 px / 1.5. Short data labels can use 14 px / 1.3.

Both are free Google Fonts under SIL OFL 1.1 and support Hungarian in their
Latin Extended character sets. For later implementation, include `latin-ext`
and verify **Árvíztűrő tükörfúrógép — Simaút**. No font files are bundled or fetched
here. The preview selects Manrope and Source Sans 3 when installed locally, then
falls back to system fonts. The hero and taglines use the display family; longer
copy uses the text family. Offline fallbacks demonstrate the layout without
requiring the exact proposed typefaces. Never typeset a replacement logo with them.

## Logo use

- Names follow `concept-N-icon-THEME.svg` and `concept-N-logo-THEME.svg`.
  `dark` means **for a dark background**, with a mint mark and chalk wordmark;
  `light` means for a light background, with forest and ink. Concept 4 adds the
  paired violet accent to the trace. The outer logo canvas is transparent; the
  rounded icon tile is part of the mark.
- Keep clear space of at least **one quarter of the icon tile side** around the
  complete asset: 16 units at the 64-unit master size. In phone headers, allow
  8 px around a 32 px tile. The built-in SVG margins do not replace this space.
- Minimum icon: **16 × 16 px**; prefer 32 px for navigation. Minimum horizontal
  lockup: **136 px wide** (30 mm in print). Below that, use the icon. Keep native
  proportions; the masters are 64 × 64 and 364 × 80 units.
- Do use the supplied pair for its intended background and keep the accent on ú.
  Keep the name **Simaút**; only the URL uses `simaut.hu`.
- Do not stretch, rotate, crop, add shadows, replace the tile, or use red/orange
  brand marks. Do not place the wordmark directly across coloured road segments.
  Keep taglines as separate text. No official-looking seals or enforcement cues.

## Voice

- **Lead with something useful.** Use informal singular Hungarian, short sentences
  and concrete verbs: look, compare, choose. The public action is opening the map;
  choosing an alternative means comparing the visible roads yourself until route
  planning ships. A small wordplay may support an invitation, never a data claim.
- **Name the cost calmly.** Say that a pothole can damage a tyre or rim, repeated
  jolts wear the suspension, and a deflected car or sudden swerve creates risk.
  Use possibility, not inevitable damage or fear. Never promise safe driving,
  damage prevention, pothole-free roads or the smoothest possible route.
- **Be a little activist through visibility.** Ask that road condition be seen
  and understood. Show repairs as clearly as deterioration. No accusations,
  political targets, outrage, shaming or claims to speak for everyone.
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
