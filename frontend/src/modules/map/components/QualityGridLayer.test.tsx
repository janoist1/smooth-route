import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import L from 'leaflet'

const { fixture } = vi.hoisted(() => ({ fixture: { map: {} } }))
vi.mock('react-leaflet', () => ({ useMap: () => fixture.map }))
import QualityGridLayer from './QualityGridLayer'

afterEach(() => { cleanup(); fixture.map = {} })

describe('QualityGridLayer attribution', () => {
  it('credits Magyar Közút only for a grid built partly from its data', () => {
    const container = document.createElement('div')
    Object.defineProperties(container, { clientWidth: { value: 300 }, clientHeight: { value: 300 } })
    const map = L.map(container).setView([47.5, 19.04], 9)
    fixture.map = map
    const control = map.attributionControl.getContainer()!
    const credit = 'Forrás: Magyar Közút Nonprofit Zrt.'
    const cells: [number, number, number][] = [[47.4, 19.0, 4]]
    const { rerender, unmount } = render(<QualityGridLayer grid={{ cell: 0.04, cells }} />)
    try {
      expect(control).not.toHaveTextContent(credit)
      rerender(<QualityGridLayer grid={{ cell: 0.04, cells, kozut: true }} />)
      expect(control).toHaveTextContent(credit)
      rerender(<QualityGridLayer grid={{ cell: 0.04, cells, kozut: false }} />)
      expect(control).not.toHaveTextContent(credit)
      rerender(<QualityGridLayer grid={{ cell: 0.04, cells, kozut: true }} />)
      unmount()
      expect(control).not.toHaveTextContent(credit)
    } finally {
      unmount()
      map.remove()
    }
  })
})
