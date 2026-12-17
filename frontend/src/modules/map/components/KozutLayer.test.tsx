import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import L from 'leaflet'
import { getStreetViewEmbedKey } from '../streetViewEmbed'
import type { KozutSegment } from '../types'
import { KozutLayer } from './KozutLayer'

let map: L.Map
let container: HTMLDivElement
const segment: KozutSegment = {
  id: 'kozut-1',
  roadNumber: '11',
  iri: 2.4,
  iriGrade: null,
  rutMm: 3,
  measuredOn: '2024-06-07',
  geojson: {
    type: 'MultiLineString',
    coordinates: [
      [[19.04, 47.5], [19.04, 47.5002]],
      [[19.04, 47.5], [19.042, 47.5]],
    ],
  },
}

vi.mock('react-leaflet', () => ({ useMap: () => map }))
vi.mock('../hooks', () => ({
  useKozutViewport: vi.fn(),
  useKozutState: () => ({ segments: [segment], grid: null }),
}))
vi.mock('../streetViewEmbed', async importOriginal => ({
  ...await importOriginal<typeof import('../streetViewEmbed')>(),
  getStreetViewEmbedKey: vi.fn(),
}))

describe('KozutLayer Street View popup', () => {
  beforeEach(() => {
    container = document.createElement('div')
    document.body.append(container)
    Object.defineProperties(container, { clientWidth: { value: 375 }, clientHeight: { value: 600 } })
    map = L.map(container, { renderer: new L.SVG() }).setView([47.5, 19.04], 14)
  })

  afterEach(() => {
    cleanup()
    map.remove()
    container.remove()
    vi.mocked(getStreetViewEmbedKey).mockReset()
    vi.restoreAllMocks()
  })

  it('links to the midpoint and bearing of the longest part without a key', () => {
    render(<KozutLayer interactive />)
    fireEvent.click(container.querySelector('.leaflet-interactive')!)

    const link = screen.getByRole('link', { name: 'Felvétel megnyitása' })
    expect(link).toHaveAttribute('href',
      'https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=47.500000,19.041000&heading=90&pitch=0',
    )
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    expect(screen.queryByTitle('Utcaképfelvétel előnézete')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Másik irány' })).not.toBeInTheDocument()
  })

  it('creates the configured preview only when opened and flips its heading', () => {
    vi.mocked(getStreetViewEmbedKey).mockReturnValue('test-key')
    const createElement = vi.spyOn(document, 'createElement')
    render(<KozutLayer interactive />)
    expect(createElement).not.toHaveBeenCalledWith('iframe')
    fireEvent.click(container.querySelector('.leaflet-interactive')!)

    const preview = screen.getByTitle('Utcaképfelvétel előnézete')
    const flip = screen.getByRole('button', { name: 'Másik irány' })
    expect(screen.getByRole('link', { name: 'Felvétel megnyitása' })).toBeInTheDocument()
    expect(preview).toHaveAttribute('loading', 'lazy')
    expect(preview).toHaveAttribute('allowfullscreen')
    expect(preview).toHaveAttribute('referrerpolicy', 'strict-origin-when-cross-origin')
    const base = 'https://www.google.com/maps/embed/v1/streetview?key=test-key&location=47.500000,19.041000'
    expect(preview).toHaveAttribute('src', `${base}&heading=90&pitch=0&fov=90`)
    fireEvent.click(flip)
    expect(preview).toHaveAttribute('src', `${base}&heading=270&pitch=0&fov=90`)
    fireEvent.click(flip)
    expect(preview).toHaveAttribute('src', `${base}&heading=90&pitch=0&fov=90`)
  })

  it('opens the detail panel in its own pane and closes it from its labelled button', () => {
    render(<KozutLayer interactive />)
    fireEvent.click(container.querySelector('.leaflet-interactive')!)

    const card = screen.getByRole('region', { name: 'Közút-mérés részletei' })
    expect(card.closest('.map-kozut-popup')).toHaveClass('sr-panel')
    expect(card.closest('.leaflet-kozutDetail-pane')?.parentElement).toBe(container)
    fireEvent.click(screen.getByRole('button', { name: 'Bezárás' }))
    expect(card).not.toBeInTheDocument()
  })

  it('keeps the existing popup open when the viewport roads refresh', () => {
    vi.mocked(getStreetViewEmbedKey).mockReturnValue('test-key')
    const { rerender } = render(<KozutLayer interactive />)
    const road = container.querySelector('.leaflet-interactive')!
    fireEvent.click(road)
    const preview = screen.getByTitle('Utcaképfelvétel előnézete')

    // The state mock returns a new segment list, as the viewport query does.
    rerender(<KozutLayer interactive />)

    expect(road).not.toBeInTheDocument()
    expect(screen.getByTitle('Utcaképfelvétel előnézete')).toBe(preview)

    rerender(<KozutLayer interactive={false} />)
    expect(preview).not.toBeInTheDocument()
  })
})
