import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  RESEARCH_STORAGE_KEY,
  captureResearchCodeFromUrl,
  clearResearchCode,
  getResearchCode,
  researchHeaders,
} from './storage'

const CODE = 'Ab3_-xY'.repeat(5) // 35 url-safe chars

const fakeHistory = () => ({ state: { k: 1 }, replaceState: vi.fn() })

afterEach(() => { vi.restoreAllMocks(); window.localStorage.clear() })

describe('research access code', () => {
  it('captures a fragment code, stores it and strips only that part', () => {
    const history = fakeHistory()
    const stored = captureResearchCodeFromUrl(
      { href: `https://simaut.hu/map?lat=47.5#kutatas=${CODE}` }, history)
    expect(stored).toBe(true)
    expect(window.localStorage.getItem(RESEARCH_STORAGE_KEY)).toBe(CODE)
    expect(history.replaceState).toHaveBeenCalledWith({ k: 1 }, '', '/map?lat=47.5')
    expect(researchHeaders()).toEqual({ 'x-research-access': CODE })
  })

  it('keeps other fragment parts', () => {
    const history = fakeHistory()
    expect(captureResearchCodeFromUrl({ href: `https://simaut.hu/#kutatas=${CODE}&x=1` }, history)).toBe(true)
    expect(history.replaceState).toHaveBeenCalledWith({ k: 1 }, '', '/#x=1')
  })

  it('still accepts and strips a legacy query parameter', () => {
    const history = fakeHistory()
    const stored = captureResearchCodeFromUrl(
      { href: `https://simaut.hu/map?lat=47.5&kutatas=${CODE}&z=9#x` }, history)
    expect(stored).toBe(true)
    expect(window.localStorage.getItem(RESEARCH_STORAGE_KEY)).toBe(CODE)
    expect(history.replaceState).toHaveBeenCalledWith({ k: 1 }, '', '/map?lat=47.5&z=9#x')
    expect(getResearchCode()).toBe(CODE)
    expect(researchHeaders()).toEqual({ 'x-research-access': CODE })
  })

  it('leaves the URL alone without the parameter', () => {
    const history = fakeHistory()
    expect(captureResearchCodeFromUrl({ href: 'https://simaut.hu/?z=9#map' }, history)).toBe(false)
    expect(history.replaceState).not.toHaveBeenCalled()
    expect(researchHeaders()).toEqual({})
  })

  it('strips but never stores a malformed code', () => {
    const history = fakeHistory()
    expect(captureResearchCodeFromUrl({ href: 'https://simaut.hu/#kutatas=<b>x</b>' }, history)).toBe(false)
    expect(history.replaceState).toHaveBeenCalledWith({ k: 1 }, '', '/')
    expect(getResearchCode()).toBeNull()
  })

  it('clears the code and survives blocked storage', () => {
    window.localStorage.setItem(RESEARCH_STORAGE_KEY, CODE)
    clearResearchCode()
    expect(getResearchCode()).toBeNull()
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
    expect(getResearchCode()).toBeNull()
    expect(captureResearchCodeFromUrl({ href: `https://simaut.hu/?kutatas=${CODE}` }, fakeHistory())).toBe(false)
    expect(researchHeaders()).toEqual({})
  })
})
