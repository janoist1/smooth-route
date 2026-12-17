import { describe, it, expect, vi, afterEach } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MapLegend } from './MapLegend'

// Photos are for insiders only (owner, 2026-12-02): the public legend must not
// invite visitors to tap frame dots for a photo.
let isAdmin = false
vi.mock('../../auth', () => ({ useViewer: () => ({ viewer: null, isAdmin, loading: false }) }))
// Zoom 17 shows road segments and frame dots for admins.
vi.mock('../hooks', () => ({ useMap: () => ({ viewport: { zoom: 17 }, routePoints: null }) }))
vi.mock('../segments/hooks', () => ({ useRoadSegments: () => ({ segmentsSupported: true }) }))

describe('MapLegend photo hint', () => {
  afterEach(cleanup)

  it('keeps the quality chips visible with details collapsed', () => {
    render(<MapLegend />)
    expect(screen.getByText('Nagyon rossz')).toBeVisible()
    expect(screen.getByText('Nincs adat')).toBeVisible()
    expect(screen.queryByTestId('legend-confidence')).not.toBeInTheDocument()
  })

  it('never mentions photos to a visitor', () => {
    isAdmin = false
    render(<MapLegend />)
    fireEvent.click(screen.getByRole('button', { name: 'Részletek', expanded: false }))
    expect(screen.queryByText(/fotóért/)).not.toBeInTheDocument()
    expect(screen.getByText(/Koppints egy útszakaszra a részletekért/)).toBeInTheDocument()
  })

  it('tells an admin that the dots open the photo', () => {
    isAdmin = true
    render(<MapLegend />)
    fireEvent.click(screen.getByRole('button', { name: 'Részletek', expanded: false }))
    expect(screen.getByText(/koppints rájuk a fotóért/)).toBeInTheDocument()
  })
})
