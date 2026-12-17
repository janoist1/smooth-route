import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { ViewerContext } from '../../auth/viewerContext'
import { RQI_LEVELS, fromSeverity as sv } from '../../ui'
import SegmentDetailCard from './SegmentDetailCard'
import { formatScore } from '../segments/labels'
import type { RoadSegment } from '../segments/types'
import { getStreetViewEmbedKey } from '../streetViewEmbed'

vi.mock('../streetViewEmbed', async importOriginal => ({
  ...await importOriginal<typeof import('../streetViewEmbed')>(),
  getStreetViewEmbedKey: vi.fn(),
}))

const segment = (over: Partial<RoadSegment> = {}): RoadSegment => ({
  id: 'seg-1',
  path: [
    [47.5, 19.04],
    [47.501, 19.04],
  ],
  // RQI values as sv(severity), 1 = best: valid for either scale numbering.
  rqi: sv(2),
  score: sv(2.34),
  pBad: 0.127,
  confidence: 0.87,
  confidenceLevel: 'high',
  nImages: 24,
  humanChecked: false,
  nHumanLabels: 0,
  modelScore: null,
  modelRqi: null,
  lengthM: 430,
  roadName: 'Váci út',
  highway: 'primary',
  captureDateMin: '2023-05',
  captureDateMax: '2025-08',
  ...over,
})

const renderCard = (over: Partial<RoadSegment> = {}, onClose = () => {}) =>
  render(<SegmentDetailCard segment={segment(over)} onClose={onClose} />)

const renderAdminCard = (over: Partial<RoadSegment> = {}) =>
  render(<MemoryRouter><ViewerContext.Provider value={{
    viewer: { clerkId: 'owner', email: null, role: 'admin' }, isAdmin: true, loading: false,
  }}>
    <SegmentDetailCard segment={segment(over)} onClose={() => {}} />
  </ViewerContext.Provider></MemoryRouter>)

describe('SegmentDetailCard', () => {
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 10, 18))
  })
  afterAll(() => vi.useRealTimers())
  afterEach(() => {
    cleanup()
    vi.mocked(getStreetViewEmbedKey).mockReset()
  })

  it('shows the road name, type and length', () => {
    renderCard()
    expect(screen.getByRole('heading', { name: 'Váci út' })).toBeInTheDocument()
    expect(screen.getByTestId('segment-subtitle')).toHaveTextContent('főút · 430 m')
  })

  it.each([
    { viewer: null, isAdmin: false, loading: false },
    { viewer: { clerkId: 'user', email: null, role: 'user' }, isAdmin: false, loading: false },
    { viewer: null, isAdmin: true, loading: true },
  ])('hides labelling until the viewer is a resolved admin: %j', viewer => {
    render(<ViewerContext.Provider value={viewer}>
      <SegmentDetailCard segment={segment()} onClose={() => {}} />
    </ViewerContext.Provider>)
    expect(screen.queryByText('Képek címkézése')).not.toBeInTheDocument()
  })

  it('links an admin to quick-rate for exactly the selected segment', () => {
    render(<MemoryRouter><ViewerContext.Provider value={{
      viewer: { clerkId: 'owner', email: null, role: 'admin' }, isAdmin: true, loading: false,
    }}>
      <SegmentDetailCard segment={segment({ id: '57403752:2' })} onClose={() => {}} />
    </ViewerContext.Provider></MemoryRouter>)
    expect(screen.getByRole('link', { name: 'Képek címkézése' })).toHaveAttribute(
      'href', '/training/quick?segment=57403752%3A2',
    )
  })

  it('titles an unnamed road by its type (without repeating it)', () => {
    renderCard({ roadName: null, highway: 'residential', lengthM: 1240 })
    expect(screen.getByRole('heading', { name: 'Lakóutca (névtelen)' })).toBeInTheDocument()
    expect(screen.getByTestId('segment-subtitle')).toHaveTextContent(/^1,2 km$/)
  })

  it('shows the quality label, score and bad-road probability', () => {
    renderCard()
    expect(screen.getByTestId('segment-quality')).toHaveTextContent('Jó')
    const max = Math.max(...RQI_LEVELS.map(level => level.value))
    expect(screen.getByTestId('segment-quality')).toHaveTextContent(
      `${formatScore(sv(2.34))} az ${max}-ös skálán`,
    )
    expect(screen.getByTestId('segment-pbad')).toHaveTextContent('Gyengébb állapot valószínűsége13%')
    expect(screen.queryByText(/Magyar Közút/)).not.toBeInTheDocument()
  })

  it('shows the official IRI, date and attribution for a segment without images', () => {
    renderCard({ qualitySource: 'kozut', kozutIri: 2.45, kozutMeasuredOn: '2025-06-10', nImages: 0 })
    expect(screen.getByText('Mérés: Magyar Közút (IRI 2,5 mm/m, 2025-06-10)')).toBeInTheDocument()
    expect(screen.getByText('Forrás: Magyar Közút Nonprofit Zrt.')).toBeInTheDocument()
    expect(screen.queryByTestId('segment-capture')).not.toBeInTheDocument()
    expect(screen.queryByTestId('segment-confidence')).not.toBeInTheDocument()
    expect(screen.queryByTestId('segment-pbad')).not.toBeInTheDocument()
  })

  it('handles a missing official measurement date', () => {
    renderCard({ qualitySource: 'kozut', kozutIri: 2, kozutMeasuredOn: null })
    expect(screen.getByText('Mérés: Magyar Közút (IRI 2,0 mm/m, ismeretlen dátum)')).toBeInTheDocument()
  })

  it('shows human verification publicly and hides the model probability', () => {
    renderCard({ humanChecked: true, nHumanLabels: 4, rqi: sv(1), score: sv(1),
      modelRqi: sv(3), modelScore: sv(2.9) })
    expect(screen.getByTestId('segment-human-checked')).toHaveTextContent('Ember által ellenőrzött becslés')
    expect(screen.getByTestId('segment-quality')).toHaveTextContent('Kiváló')
    expect(screen.queryByTestId('segment-pbad')).not.toBeInTheDocument()
    expect(screen.queryByTestId('segment-model-estimate')).not.toBeInTheDocument()
    expect(screen.getByTestId('segment-confidence-explanation')).toHaveTextContent('ember is ellenőrizte')
  })

  it('shows the original model estimate only to a resolved admin', () => {
    render(<MemoryRouter><ViewerContext.Provider value={{
      viewer: { clerkId: 'owner', email: null, role: 'admin' }, isAdmin: true, loading: false,
    }}>
      <SegmentDetailCard segment={segment({ humanChecked: true, nHumanLabels: 4,
        modelRqi: sv(3), modelScore: sv(2.9) })} onClose={() => {}} />
    </ViewerContext.Provider></MemoryRouter>)
    expect(screen.getByTestId('segment-model-estimate')).toHaveTextContent(`Modell becslése: Közepes (${formatScore(sv(2.9))})`)
    expect(screen.queryByTestId('segment-pbad')).not.toBeInTheDocument()
  })

  it('explains the confidence in plain words', () => {
    renderCard()
    const block = screen.getByTestId('segment-confidence')
    expect(block).toHaveTextContent('Megbízhatóság: magas (87%)')
    expect(screen.getByTestId('segment-confidence-explanation')).toHaveTextContent('24 fotófelvétel alapján; a képek egybehangzóan ugyanazt mutatják.')
  })

  it('warns about a low-confidence estimate', () => {
    renderCard({ confidence: 0.2, confidenceLevel: 'low', nImages: 2 })
    const block = screen.getByTestId('segment-confidence')
    expect(block).toHaveTextContent('Megbízhatóság: alacsony (20%)')
    expect(screen.getByTestId('segment-confidence-explanation')).toHaveTextContent('2 fotófelvétel alapján; kevés a kép, vagy a becslések ellentmondanak')
  })

  it('shows the capture range without a warning for recent images', () => {
    renderCard()
    expect(screen.getByTestId('segment-capture')).toHaveTextContent('Felvétel ideje: 2023-05 – 2025-08')
    expect(screen.queryByRole('note')).not.toBeInTheDocument()
    expect(screen.queryByTestId('segment-partly-stale')).not.toBeInTheDocument()
  })

  it('warns when even the newest image is older than 4 years', () => {
    renderCard({ captureDateMin: '2012-07', captureDateMax: '2019-06' })
    expect(screen.getByTestId('segment-capture')).toHaveTextContent('2012-07 – 2019-06')
    expect(screen.getByRole('note')).toHaveTextContent('4 évnél régebbi képek')
  })

  it('only hints when part of the images is old', () => {
    renderCard({ captureDateMin: '2019-06', captureDateMax: '2025-08' })
    expect(screen.queryByRole('note')).not.toBeInTheDocument()
    expect(screen.getByTestId('segment-partly-stale')).toHaveTextContent(
      'A képek egy része 4 évnél régebbi.',
    )
  })

  it('says unknown (and does not warn) without capture dates', () => {
    renderCard({ captureDateMin: null, captureDateMax: null })
    expect(screen.getByTestId('segment-capture')).toHaveTextContent('Felvétel ideje: ismeretlen')
    expect(screen.queryByRole('note')).not.toBeInTheDocument()
  })

  it('links to the midpoint along the segment without embedding when the key is unset', () => {
    renderCard()
    const link = screen.getByRole('link', { name: 'Helyszín megtekintése a Google Térképen' })
    expect(link).toHaveAttribute(
      'href',
      'https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=47.500500,19.040000&heading=0&pitch=0',
    )
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    expect(screen.queryByTitle('Utcaképfelvétel előnézete')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Másik irány' })).not.toBeInTheDocument()
  })

  it('keeps the live image preview off the public card (it would read as the source)', () => {
    vi.mocked(getStreetViewEmbedKey).mockReturnValue('test-key')
    renderCard()
    expect(screen.queryByTitle('Utcaképfelvétel előnézete')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Helyszín megtekintése a Google Térképen' })).toBeInTheDocument()
    expect(screen.getByTestId('segment-disclaimer')).toHaveTextContent('Tájékoztató jellegű becslés')
  })

  it('shows admins a lazy Street View preview with a direction toggle when the key is set', () => {
    vi.mocked(getStreetViewEmbedKey).mockReturnValue('test-key')
    renderAdminCard()

    const preview = screen.getByTitle('Utcaképfelvétel előnézete')
    const flip = screen.getByRole('button', { name: 'Másik irány' })
    expect(screen.getByRole('link', { name: 'Helyszín megtekintése a Google Térképen' })).toBeInTheDocument()
    expect(preview).toHaveAttribute('loading', 'lazy')
    expect(preview).toHaveAttribute('allowfullscreen')
    expect(preview).toHaveAttribute('referrerpolicy', 'strict-origin-when-cross-origin')
    const base = 'https://www.google.com/maps/embed/v1/streetview?key=test-key&location=47.500500,19.040000'
    expect(preview).toHaveAttribute('src', `${base}&heading=0&pitch=0&fov=90`)
    fireEvent.click(flip)
    expect(preview).toHaveAttribute('src', `${base}&heading=180&pitch=0&fov=90`)
    fireEvent.click(flip)
    expect(preview).toHaveAttribute('src', `${base}&heading=0&pitch=0&fov=90`)
  })

  it('handles an unrated segment', () => {
    renderCard({ rqi: null, score: null, pBad: null })
    expect(screen.getByTestId('segment-quality')).toHaveTextContent('Nincs adat')
    expect(screen.getByTestId('segment-quality')).not.toHaveTextContent('skálán')
    expect(screen.queryByTestId('segment-pbad')).not.toBeInTheDocument()
  })

  it('closes from the × button', () => {
    const onClose = vi.fn()
    renderCard({}, onClose)
    fireEvent.click(screen.getByRole('button', { name: 'Bezárás' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('steps aside on a phone while a frame card is open', () => {
    render(<SegmentDetailCard segment={segment()} onClose={() => {}} behind />)
    expect(screen.getByRole('region', { name: 'Útszakasz részletei' })).toHaveClass('road-card--behind')
  })
})
