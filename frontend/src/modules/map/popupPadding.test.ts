import { describe, expect, it } from 'vitest'
import { getPopupPadding } from './popupPadding'

describe('getPopupPadding', () => {
  const popupWidth = 326

  it('reserves room to the right of the planner and below the nav on a wide map', () => {
    const map = new DOMRect(100, 50, 900, 600)
    const nav = new DOMRect(620, 74, 356, 42)
    const planner = new DOMRect(160, 70, 320, 400)

    expect(getPopupPadding(map, popupWidth, { nav, planner })).toEqual({
      topLeft: [396, 82],
      bottomRight: [16, 16],
    })
  })

  it('reserves room below the planner when the popup cannot fit beside it', () => {
    const map = new DOMRect(0, 0, 390, 844)
    const nav = new DOMRect(52, 12, 326, 38)
    const planner = new DOMRect(8, 76, 340, 260)

    expect(getPopupPadding(map, popupWidth, { nav, planner })).toEqual({
      topLeft: [16, 352],
      bottomRight: [16, 16],
    })
  })

  it('uses the nav alone when the planner is absent', () => {
    const map = new DOMRect(0, 0, 390, 844)
    const nav = new DOMRect(52, 12, 326, 38)

    expect(getPopupPadding(map, popupWidth, { nav })).toEqual({
      topLeft: [16, 66],
      bottomRight: [16, 16],
    })
  })

  it('clears the zoom control and ignores panels outside the map', () => {
    const map = new DOMRect(0, 0, 390, 844)
    const planner = new DOMRect(-320, 76, 320, 260)
    const zoom = new DOMRect(10, 10, 34, 64)

    expect(getPopupPadding(map, popupWidth, { planner, zoom })).toEqual({
      topLeft: [16, 90],
      bottomRight: [16, 16],
    })
  })
})
