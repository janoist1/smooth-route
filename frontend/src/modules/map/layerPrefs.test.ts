import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_LAYER_PREFS, LAYER_PREFS_KEY, loadLayerPrefs, saveLayerPrefs } from './layerPrefs'

afterEach(() => { vi.restoreAllMocks(); window.localStorage.clear() })

describe('layer prefs', () => {
  it('defaults to the light map and a closed popover with overlays off', () => {
    expect(loadLayerPrefs()).toEqual({ mapStyle: 'light', open: false, kozut: false, dimStale: false })
  })

  it('round-trips and ignores malformed values', () => {
    saveLayerPrefs({ mapStyle: 'satellite', open: true, kozut: true, dimStale: false })
    expect(loadLayerPrefs()).toEqual({ mapStyle: 'satellite', open: true, kozut: true, dimStale: false })
    window.localStorage.setItem(LAYER_PREFS_KEY, '{"open":"yes","kozut":1,"mapStyle":"unknown"}')
    expect(loadLayerPrefs()).toEqual(DEFAULT_LAYER_PREFS)
    window.localStorage.setItem(LAYER_PREFS_KEY, '{"open":true,"kozut":true,"dimStale":false}')
    expect(loadLayerPrefs()).toEqual({ mapStyle: 'light', open: true, kozut: true, dimStale: false })
    window.localStorage.setItem(LAYER_PREFS_KEY, 'not json')
    expect(loadLayerPrefs()).toEqual(DEFAULT_LAYER_PREFS)
  })

  it('survives unavailable storage', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
    expect(loadLayerPrefs()).toEqual(DEFAULT_LAYER_PREFS)
    expect(() => saveLayerPrefs({ mapStyle: 'dark', open: true, kozut: false, dimStale: true })).not.toThrow()
  })
})
