# Simaút visual identity

Proposal for T-122. Open [the offline comparison](../brand/preview.html) in a
browser; it needs no server, fonts, scripts or network. Assets and colour tokens
are in [brand/](../brand/). This proposal does not change the application.

## Concepts and recommendation

1. **Smooth ribbon — recommended.** A road forms an S: a small kink at the lower
   entrance resolves into a calm upper curve. The single silhouette connects the
   name with the promise, stays recognisable at 16 px and feels friendly without
   a mascot. Its unbroken centre line is an abstract road cue, not road signage.
2. **Open waypoint.** An angular, open road folds inward to locate a place. Its
   diamond geometry and turning lane replace the familiar teardrop and circular
   pin hole. Stronger mapping cue; the inner turn is busier at favicon size.
3. **Acute route.** A bold ú and a curved, violet acute accent make the Hungarian
   name the idea. The same curve sits over the ú in the wordmark. Most distinctive
   language connection; the standalone letter needs more brand familiarity.

All six horizontal lockups use original, manually drawn geometric letter paths,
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
here. The preview uses local system fallbacks, so it demonstrates layout rather
than the exact proposed typefaces. Never typeset a replacement logo with them.

## Logo use

- Names follow `concept-N-icon-THEME.svg` and `concept-N-logo-THEME.svg`.
  `dark` means **for a dark background**, with a mint mark and chalk wordmark;
  `light` means for a light background, with forest and ink. The outer logo canvas
  is transparent; the rounded icon tile is part of the mark.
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

## Voice and Hungarian samples

Be warm, direct and useful. A small wordplay is welcome; the map stays factual.
Say that quality is estimated and tied to the image date. Avoid perfect-road,
safety or complete-coverage promises. Keep route-planning copy out of public
round-one samples until that feature ships, as required by [LAUNCH.md](LAUNCH.md).

1. **Preferred tagline:** „Jó tudni, merre simább.”
2. **Invitation:** „Nézd meg az utat, mielőtt útnak indulsz.”
3. **Playful alternative:** „Sima ügy? Nézz rá a térképen.”
4. **Empty state:** „Itt még nincs útminőségadatunk.”
5. **Trust copy:** „A becslés a felvétel idején látható burkolatról szól.”

The phone scenes in the preview are illustrative, with no live map or data.
