// Brand colours that code needs as values (Leaflet path options, canvas
// drawing). Mirrors brand/palette.json; brand.test.ts fails if they drift.
// CSS uses the --sr-* custom properties in src/styles/tokens.css instead.
// Road-quality colours are NOT here: use getRQIColor / RQI_LEVELS.
export const BRAND = {
  brand: '#0b63c5',
  brandStrong: '#084c99',
  ink: '#15202b',
  muted: '#5b6672',
  surface: '#ffffff',
} as const

export const MAP_COLORS = {
  /** Planned route: a wide band under the quality-coloured segments. Never blue (brand) or a level colour. */
  route: '#6d28d9',
  /** Alternative (not selected) routes. */
  routeAlt: '#a78bfa',
  /** Dark outline under segments so the quality colours keep contrast on light base maps. */
  casing: '#15202b',
  /** Halo under the selected segment. */
  selectionHalo: '#ffffff',
} as const
