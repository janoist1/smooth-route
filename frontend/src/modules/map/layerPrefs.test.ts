import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_LAYER_PREFS, LAYER_PREFS_KEY, loadLayerPrefs, saveLayerPrefs } from './layerPrefs'

afterEach(() => { vi.restoreAllMocks(); window.localStorage.clear() })

describe('layer prefs', () => {
  it('defaults to a closed popover with overlays off', () => {
    expect(loadLayerPrefs()).toEqual({ open: false, kozut: false, dimStale: false })
  })

  it('round-trips and ignores malformed values', () => {
    saveLayerPrefs({ open: true, kozut: true, dimStale: false })
    expect(loadLayerPrefs()).toEqual({ open: true, kozut: true, dimStale: false })
    window.localStorage.setItem(LAYER_PREFS_KEY, '{"open":"yes","kozut":1}')
    expect(loadLayerPrefs()).toEqual(DEFAULT_LAYER_PREFS)
    window.localStorage.setItem(LAYER_PREFS_KEY, 'not json')
    expect(loadLayerPrefs()).toEqual(DEFAULT_LAYER_PREFS)
  })

  it('survives unavailable storage', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
    expect(loadLayerPrefs()).toEqual(DEFAULT_LAYER_PREFS)
    expect(() => saveLayerPrefs({ open: true, kozut: false, dimStale: true })).not.toThrow()
  })
})
