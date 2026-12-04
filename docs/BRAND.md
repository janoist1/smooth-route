# Simaút visual identity

Round-three proposal for T-122, 2026-12-02. Based on the owner's
[mission](LAUNCH.md#0-mission-owner-2026-12-02) and the
[Hungarian-road fact base](research/hu-road-visuals.md). The
[offline comparison](../brand/preview.html) uses only relative asset references
and bundled fonts; it needs no server, scripts or network. Assets and colour
tokens live in [brand/](../brand/), with product text in the unchanged
[Hungarian copy kit](../brand/copy.md).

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

## Round-three directions

The owner rejected the full rounds 1–2 identity: mint/violet, abstract ribbons and
arrows. This round starts again from [Hungarian road visuals](research/hu-road-visuals.md),
using original lettering, paint and material motifs. The hex values below are
brand choices, not official road-sign specifications; the research found no
verified official hex values. These are digital identity proposals, pending the
lead's rendered review and the owner's choice.

### 1. Országút

Green and white, compact rectangular modules and a squared **ú** monogram bring
the national-road wayfinding world into the name Simaút. The visual sources are
[§1 Signs](research/hu-road-visuals.md#1-signs), the cautiously documented DIN-like
lettering in [§2 Typeface](research/hu-road-visuals.md#2-typeface), and the chainage
notation in [§5 Roadside furniture](research/hu-road-visuals.md#5-roadside-furniture).
The symbol contains a letter rather than a route number, with no inset border,
destination arrow, shield or official plate outline. Its green tick-grid pattern
borrows kilometre rhythm and a small motorway-blue inset; it does not reconstruct
a kilometre post, whose physical appearance remains unverified in the research.

**Risk:** this is the closest direction to an authority's wayfinding system.
Keep it editorial and clearly named Simaút; never place the mark on a sign-shaped
board or introduce real route badges into the lockup. Green brand panels and
green map ratings must remain distinct by context and labelling.

### 2. Aszfalt és festék — recommended

A rough-cut asphalt block holds an original stencil **S**, with white paint above
and below one yellow repair seam. The source vocabulary is white ordinary and
yellow temporary paint in [§4 Road markings](research/hu-road-visuals.md#4-road-markings),
with black/white contrast from [§5 Roadside furniture](research/hu-road-visuals.md#5-roadside-furniture)
and patching from [§7 Surfaces](research/hu-road-visuals.md#7-surfaces).
The seamless tile combines irregular patches, aggregate dots and an interrupted
white centre line; the patch geometry and dash proportions are original graphic
interpretations, not measured road specifications. Heavy Inter lettering and
flat paint blocks make the identity feel practical and visible without an arrow,
road-in-perspective emblem or official pictogram.

**Risk:** too much yellow would imply a diversion or maintenance contractor.
Use white as the dominant paint, yellow as a small seam or action accent, and
independent-project wording in the product. The tile is background material,
never a texture over coloured data lines.

### 3. Kátyú és kockakő

Warm stone, basalt shadows and clay give the identity the material character of
Budapest setts documented in [§7 Surfaces](research/hu-road-visuals.md#7-surfaces).
The original symbol compares a stepped, uneven joint above a straight one,
drawing only the rough/smooth idea from A-013 in
[§3 Uneven road, potholes, road works](research/hu-road-visuals.md#3-uneven-road-potholes-road-works).
Its two open strokes have no filled hill silhouette, triangular enclosure or
warning-sign composition, and the staggered stone tile uses invented joints
rather than a traced pavement photograph. Instrument Serif adds a human,
editorial wordmark beside the block, while Inter keeps map labels practical.

**Risk:** the stone and serif pairing could read as heritage, paving or a
Budapest-only initiative. Keep the surface-profile symbol and useful map copy
prominent; do not make cobbles a promise about national coverage. Clay is a
material accent, separate from the data's orange and red ratings.

**Recommendation: direction 2, Aszfalt és festék.** Patched asphalt and fresh paint
are the most immediate everyday-road references of these three, and support the
mission's honest attention to both damage and repair. The simple stencil remains
structurally clear at small sizes, while the neutral identity gives the map its
own colour space. Direction 1 has the highest official-sign confusion risk;
direction 3 brings the strongest local material character but needs more copy to
explain the tool. Final small-size and overall visual judgement belongs to the
lead's rendered comparison; no browser or renderer was launched in this session.

## Identity palettes

| Role | 1 · Országút | 2 · Aszfalt és festék | 3 · Kátyú és kockakő |
|---|---|---|---|
| Primary | Road green `#14633d` | Asphalt `#242726` | Warm stone `#6e503d` |
| Secondary | Motorway blue `#266da6` | Temporary paint `#f2ca30` | Clay `#b76a43` |
| Canvas | Sign-paper `#f2f1e7` | Chalk `#f4f3ec` | Limestone `#f3eee4` |
| Surface | Verges `#e1e5d6` | Worn paint `#e0e0d7` | Mortar `#e5dccd` |
| Ink / dark canvas | `#172c22` | `#202322` | `#302e2a` |
| Inverse text | `#fcfbf2` | `#faf9f0` | `#faf3e6` |
| Muted text | `#58675b` | `#62665e` | `#726453` |
| Rule / border | `#c6cfc0` | `#c3c6ba` | `#cfc3b0` |

Additional role tokens and each direction's `map_levels` block are in
[palette.json](../brand/palette.json). Use inverse text on the green/stone/asphalt
primary actions; use ink on yellow. Patterns sit in dedicated material strips,
away from map data and body text.

Across all directions, avoid Magyar Közút's single-colour navy `#002856`, its
perspective-road emblem, and BKK's dark-purple identity. No marks, lettering or
lockups are taken from Útinform, HU-GO or e-matrica. The reference boundary is
[§8 Brands to keep clear of](research/hu-road-visuals.md#8-brands-to-keep-clear-of);
these are distinct design proposals, not a trademark clearance.

## Map palettes and verification

**Good can be blue-green.** These proposals replace the earlier blue-only design
assumption with two green-family ratings that retain a blue component and a clear
lightness difference. Amber, orange and dark red then describe the remaining
levels. A generic green-to-red ramp is not a substitute: each complete set must
pass the same checks. Keep the five labels in the canonical good → bad order.

| Canonical label | 1 · Országút | 2 · Aszfalt és festék | 3 · Kátyú és kockakő |
|---|---|---|---|
| Kiváló | `#0f6b5c` | `#12675e` | `#155e60` |
| Jó | `#2fae8f` | `#3cab91` | `#3fa68c` |
| Közepes | `#e0a400` | `#dfac16` | `#dca51d` |
| Rossz | `#e8632b` | `#df672b` | `#e26a36` |
| Nagyon rossz | `#b3172c` | `#ac1836` | `#a71932` |

The reproducible checker is [brand/check_palettes.py](../brand/check_palettes.py)
(standard library only). It decodes sRGB to linear RGB, applies the
[Machado, Oliveira & Fernandes matrices at severity 1.0](https://www.inf.ufrgs.br/~oliveira/pubs_files/CVD_Simulation/CVD_Simulation.html),
clips the result to the display gamut, then converts linear RGB through D65 XYZ
to CIELAB and computes Euclidean dE76 for **all ten pairs**. Matrix values were
cross-checked against the
[Colour science implementation](https://github.com/colour-science/colour/blob/develop/colour/blindness/datasets/machado2010.py).
Normal vision skips simulation; there is no 8-bit re-quantization after simulation.
The gates use unrounded distances: **normal ≥ 20; deutan ≥ 12; protan ≥ 12**.

Run from the repository root in this worktree:

```bash
/Users/i/Dev/smooth-route/.venv/bin/python brand/check_palettes.py
# Add --all-pairs to list every comparison, rather than only the minima.
```

Measured 2026-12-02:

| Direction | Normal min dE76 | Deutan min dE76 | Protan min dE76 | Gate |
|---|---:|---:|---:|---|
| 1. Országút | 27.34 | 18.35 | 17.43 | PASS |
| 2. Aszfalt és festék | 27.72 | 19.98 | 14.22 | PASS |
| 3. Kátyú és kockakő | 32.54 | 18.55 | 18.17 | PASS |

For every direction the limiting pairs are Kiváló/Jó in normal vision,
Közepes/Rossz under deutan simulation, and Kiváló/Nagyon rossz under protan
simulation. This verifies the requested separation criterion; line/background
contrast and interpretation still need the rendered map review. The phone
studies use a dark `#302e2a` casing on a neutral map, explicit text labels and no
material texture beneath the road colours. Unknown is `#848882`, labelled
“Nincs adat”, outside the five-colour distance check; it never implies good roads.

**Proposal scope:** the runtime colours and scale still come from
[shared/rqi_scale.json](../shared/rqi_scale.json). This ticket changes only brand
proposals; the checker and preview read canonical keys, labels and ordering from
that scale at generation/check time. After a direction is selected, adopting its
colours requires a separate canonical-scale update and sync using
[shared/README.md](../shared/README.md#changing-the-scale), with the application
map checked at actual line widths. Never substitute brand tokens for quality data.

## Typography

| Direction | Logo / display | Product text and map labels | Licence |
|---|---|---|---|
| 1 · Országút | Archivo 700 in the wordmark; 650 in headings, width axis 85 | Inter 400 / 600 | SIL OFL 1.1 for both |
| 2 · Aszfalt és festék | Inter 850, compact spacing | Inter 400 / 600 | SIL OFL 1.1 |
| 3 · Kátyú és kockakő | Instrument Serif 400 | Inter 400 / 600 | SIL OFL 1.1 for both |

Archivo supplies an open-licensed industrial alternative with DIN-like proportions;
this is not a claim that Hungarian signs officially use DIN. Each font's bundled
cmap was checked for **Árvíztűrő tükörfúrógép — Simaút**, including ő and ű.
The SVG wordmarks are outlined from these fonts, so no font installation is
needed to display them. Three unmodified font files in [brand/fonts/](../brand/fonts/)
let the HTML display the intended headings and text offline, with copyright
notices and the full [SIL OFL 1.1 licence](../brand/fonts/LICENSE.txt).
The upstream licences are [Archivo](https://github.com/google/fonts/blob/main/ofl/archivo/OFL.txt),
[Inter](https://github.com/google/fonts/blob/main/ofl/inter/OFL.txt) and
[Instrument Serif](https://github.com/google/fonts/blob/main/ofl/instrumentserif/OFL.txt).

Start product body text at 16 px / 1.5, headings at 32–40 px / 1.1; use the serif
only for short display lines. The phone studies are compact hero-layout reviews,
not production typography specifications. Keep the name **Simaút** and its acute
accent; only the URL uses `simaut.hu`.

## Logo, icon and pattern use

- Files are `d-logo-light.svg`, `d-logo-dark.svg`, `d-icon.svg` and `d-pattern.svg`,
  where `d` is 1, 2 or 3. `light` means for a light background, `dark` for a dark
  background. Both lockups have transparent outer canvases and include the symbol.
- Icon masters are 64 × 64 units. The same master is shown at **16, 32 and 180 px**
  in the [comparison](../brand/preview.html). Direction 1 has an 8-unit main stroke
  and 4-unit accent gap; direction 2 has 8-unit paint bars; direction 3 has 6- and
  8-unit profiles. No fine texture or small lettering enters the icon.
- Keep at least 16 master units of clear space around each standalone icon and
  lockup. Minimum icon size is 16 px; prefer 32 px in navigation. Minimum lockup
  width is 144 px; below that use the icon, rather than shrinking the wordmark.
- Patterns are repeat tiles: direction 1 is 192 × 128, direction 2 is 144 × 144,
  direction 3 is 160 × 128 units. Repeat at native proportions; retain the tile
  edges. They are decorative interpretations of materials and rhythm, never
  official markings or measured condition evidence.
- Use supplied proportions, lettering and colours. Keep taglines separate from
  the logo. Do not wrap the mark in a triangle, sign border or route-number plate,
  or add arrows, coats of arms, official initials or authority wording.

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
This constraint applies to all three proposals, including the recommended one.

## Archive and review state

All sixteen prior SVGs, the previous preview and palette are preserved in
[brand/archive/round-2/](../brand/archive/round-2/), with a
[round-two brand-brief snapshot](../brand/archive/round-2/BRAND.md) and a copy-kit
snapshot. The [archived comparison](../brand/archive/round-2/preview.html) retains
working local asset links. The current [Hungarian copy kit](../brand/copy.md)
is unchanged. The visual section of this document replaces the rejected
recommendations; positioning and voice are retained.

Static checks cover SVG validity, local links, font character coverage, preview
colour consistency and the palette gates. Visual rendering, 16/32 px optical
judgement, outdoor artwork clearance and the owner's final direction choice
remain open. No application files were changed, and no commit or push was made.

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
