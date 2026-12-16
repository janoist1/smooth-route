// Per-browser map layer preferences (layers popover open/closed, optional
// overlays). Browser storage can be missing or throw (private mode, blocked
// site data), so every access is guarded and falls back to the default.

import { isMapStyle, type MapStyle } from './baseMaps'

export interface LayerPrefs {
  /** Key of the base map. */
  mapStyle: MapStyle
  /** Layers popover open. Closed by default. */
  open: boolean
  /** Admin Magyar Közút measurement overlay. */
  kozut: boolean
  /** Dim estimates from old Street View images. */
  dimStale: boolean
}

export const LAYER_PREFS_KEY = 'map.layerPrefs.v1'
export const DEFAULT_LAYER_PREFS: LayerPrefs = { mapStyle: 'light', open: false, kozut: false, dimStale: false }

export function loadLayerPrefs(): LayerPrefs {
  try {
    const raw = window.localStorage.getItem(LAYER_PREFS_KEY)
    if (!raw) return DEFAULT_LAYER_PREFS
    const parsed = JSON.parse(raw) as Partial<Record<keyof LayerPrefs, unknown>>
    return {
      mapStyle: isMapStyle(parsed.mapStyle) ? parsed.mapStyle : DEFAULT_LAYER_PREFS.mapStyle,
      open: parsed.open === true,
      kozut: parsed.kozut === true,
      dimStale: parsed.dimStale === true,
    }
  } catch {
    return DEFAULT_LAYER_PREFS
  }
}

export function saveLayerPrefs(prefs: LayerPrefs): void {
  try {
    window.localStorage.setItem(LAYER_PREFS_KEY, JSON.stringify(prefs))
  } catch {
    // Storage unavailable: the choice simply lasts for this page view.
  }
}
