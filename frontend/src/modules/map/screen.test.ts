import { describe, it, expect, afterEach, vi } from 'vitest'
import { NARROW_SCREEN_MAX_PX, isNarrowScreen } from './screen'

// jsdom has no matchMedia: stub one that answers from a fake viewport size.
const stubViewport = (width: number) => {
  const matchMedia = vi.fn((query: string) => {
    const maxWidth = /max-width:\s*(\d+)px/.exec(query)
    const matches = maxWidth !== null && width <= Number(maxWidth[1])
    return { matches } as MediaQueryList
  })
  vi.stubGlobal('matchMedia', matchMedia)
  return matchMedia
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('screen breakpoints', () => {
  it('uses the same phone breakpoint as roadCards.css', () => {
    expect(NARROW_SCREEN_MAX_PX).toBe(600)
    const matchMedia = stubViewport(390)
    isNarrowScreen()
    expect(matchMedia).toHaveBeenCalledWith('(max-width: 600px)')
  })

  it('is narrow up to and including the breakpoint', () => {
    stubViewport(NARROW_SCREEN_MAX_PX)
    expect(isNarrowScreen()).toBe(true)
    stubViewport(NARROW_SCREEN_MAX_PX + 1)
    expect(isNarrowScreen()).toBe(false)
  })

  it('is false where matchMedia is unavailable', () => {
    vi.stubGlobal('matchMedia', undefined)
    expect(isNarrowScreen()).toBe(false)
  })
})
