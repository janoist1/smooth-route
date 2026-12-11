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

    const link = screen.getByRole('link', { name: 'Megnyitás Street View-ban' })
    expect(link).toHaveAttribute('href',
      'https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=47.500000,19.041000&heading=90&pitch=0',
    )
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    expect(screen.queryByTitle('Street View előnézet')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Másik irány' })).not.toBeInTheDocument()
  })

  it('creates the configured preview only when opened and flips its heading', () => {
    vi.mocked(getStreetViewEmbedKey).mockReturnValue('test-key')
    const createElement = vi.spyOn(document, 'createElement')
    render(<KozutLayer interactive />)
    expect(createElement).not.toHaveBeenCalledWith('iframe')
    fireEvent.click(container.querySelector('.leaflet-interactive')!)

    const preview = screen.getByTitle('Street View előnézet')
    const flip = screen.getByRole('button', { name: 'Másik irány' })
    expect(screen.getByRole('link', { name: 'Megnyitás Street View-ban' })).toBeInTheDocument()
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

  it('pans with fresh overlay padding each time the popup opens', () => {
    vi.spyOn(container, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 375, 600))
    const panBy = vi.spyOn(map, 'panBy').mockReturnValue(map)
    const onOpen = vi.fn<(event: L.PopupEvent) => void>()
    map.on('popupopen', onOpen)

    const { container: overlays } = render(<>
      <div className="fnav" />
      <div className="route-planner" />
      <KozutLayer interactive />
    </>)
    const nav = overlays.querySelector('.fnav')!
    const planner = overlays.querySelector<HTMLElement>('.route-planner')!
    vi.spyOn(nav, 'getBoundingClientRect').mockReturnValue(new DOMRect(40, 12, 320, 38))
    vi.spyOn(planner, 'getBoundingClientRect').mockReturnValue(new DOMRect(8, 76, 352, 240))

    const road = container.querySelector('.leaflet-interactive')!
    fireEvent.click(road)

    const openedPopup = onOpen.mock.calls[0][0].popup
    expect(openedPopup.options.autoPanPaddingTopLeft).toEqual(L.point(16, 332))
    expect(openedPopup.options.autoPanPaddingBottomRight).toEqual(L.point(16, 16))
    expect(panBy).toHaveBeenCalledTimes(1)

    openedPopup.close()
    planner.style.visibility = 'hidden'
    fireEvent.click(road)

    expect(onOpen).toHaveBeenCalledTimes(2)
    expect(openedPopup.options.autoPanPaddingTopLeft).toEqual(L.point(16, 66))
    expect(panBy).toHaveBeenCalledTimes(2)
  })

  it('keeps the existing popup open when the viewport roads refresh', () => {
    vi.mocked(getStreetViewEmbedKey).mockReturnValue('test-key')
    const { rerender } = render(<KozutLayer interactive />)
    const road = container.querySelector('.leaflet-interactive')!
    fireEvent.click(road)
    const preview = screen.getByTitle('Street View előnézet')

    // The state mock returns a new segment list, as the viewport query does.
    rerender(<KozutLayer interactive />)

    expect(road).not.toBeInTheDocument()
    expect(screen.getByTitle('Street View előnézet')).toBe(preview)

    rerender(<KozutLayer interactive={false} />)
    expect(preview).not.toBeInTheDocument()
  })
})
