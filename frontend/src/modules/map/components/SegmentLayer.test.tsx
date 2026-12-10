import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render } from '@testing-library/react'
import L from 'leaflet'
import type { RoadSegment } from '../segments/types'
import type { SegmentStyle } from '../segments/style'

const { lines, fixture } = vi.hoisted(() => ({
  lines: [] as Array<{
    style: Partial<SegmentStyle>
    handlers: Record<string, () => void>
    setStyle: (style: Partial<SegmentStyle>) => void
  }>,
  fixture: { map: {} },
}))
vi.mock('react-leaflet', () => ({ useMap: () => fixture.map }))
vi.mock('leaflet', async importOriginal => ({
  default: {
    ...(await importOriginal<typeof import('leaflet')>()),
    Browser: { mobile: true },
    layerGroup: () => ({ addLayer: vi.fn(), addTo: vi.fn(), remove: vi.fn() }),
    polyline: () => {
      const line = {
        style: {} as Partial<SegmentStyle>,
        handlers: {} as Record<string, () => void>,
        setStyle(style: Partial<SegmentStyle>) { Object.assign(this.style, style) },
        on(event: string, handler: () => void) { this.handlers[event] = handler },
        addTo() { return this },
        remove: vi.fn(),
        bringToBack: vi.fn(),
      }
      lines.push(line)
      return line
    },
  },
}))
import SegmentLayer from './SegmentLayer'

afterEach(() => { cleanup(); lines.length = 0; fixture.map = {} })

describe('SegmentLayer selection', () => {
  it('keeps the selected segment style through mouseover and mouseout and restores it on deselection', () => {
    const segment = {
      id: 's1', path: [[47.5, 19.04], [47.51, 19.05]], rqi: null,
      confidence: 0.2, confidenceLevel: 'low', captureDateMax: '2000-01',
    } as RoadSegment
    const props = { segments: [segment], zoom: 14, dimStale: true, interactive: true, onSelect: vi.fn() }
    const { rerender } = render(<SegmentLayer {...props} selected={segment} />)
    const line = lines[1]
    const selectedStyle = { ...line.style }
    expect(selectedStyle.opacity).toBe(1)
    act(() => { line.handlers.mouseover() })
    expect(line.style).toEqual(selectedStyle)
    act(() => { line.handlers.mouseout() })
    expect(line.style).toEqual(selectedStyle)
    rerender(<SegmentLayer {...props} selected={null} />)
    act(() => { line.handlers.mouseover(); line.handlers.mouseout() })
    expect(line.style.opacity).toBeLessThan(1)
  })

  it('credits official lines only while they are visible and removes the credit on unmount', () => {
    const container = document.createElement('div')
    Object.defineProperties(container, { clientWidth: { value: 300 }, clientHeight: { value: 300 } })
    const map = L.map(container).setView([47.5, 19.04], 14)
    fixture.map = map
    const segment = {
      id: 's1', path: [[47.5, 19.01], [47.5, 19.07]], qualitySource: 'kozut',
      confidence: 1, confidenceLevel: 'high',
    } as RoadSegment
    const props = { zoom: 14, dimStale: false, interactive: true, onSelect: vi.fn() }
    const { rerender, unmount } = render(<SegmentLayer {...props} segments={[segment]} selected={null} />)
    const control = map.attributionControl.getContainer()!
    const credit = 'Forrás: Magyar Közút Nonprofit Zrt.'
    try {
      expect(control).toHaveTextContent(credit)
      act(() => { map.setView([47.5, 19.5], 14, { animate: false }) })
      expect(control).not.toHaveTextContent(credit)
      act(() => { map.setView([47.5, 19.04], 14, { animate: false }) })
      expect(control).toHaveTextContent(credit)
      rerender(<SegmentLayer {...props} segments={[]} selected={segment} />)
      expect(control).toHaveTextContent(credit)
      rerender(<SegmentLayer {...props} segments={[{ ...segment, qualitySource: 'model' }]} selected={null} />)
      expect(control).not.toHaveTextContent(credit)
      rerender(<SegmentLayer {...props} segments={[segment]} selected={null} />)
      unmount()
      expect(control).not.toHaveTextContent(credit)
    } finally {
      unmount()
      map.remove()
    }
  })
})
