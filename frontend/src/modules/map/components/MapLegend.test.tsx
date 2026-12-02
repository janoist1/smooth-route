import { describe, it, expect, vi, afterEach } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { MapLegend } from './MapLegend'

// Photos are for insiders only (owner, 2026-12-02): the public legend must not
// invite visitors to tap frame dots for a photo.
let isAdmin = false
vi.mock('../../auth', () => ({ useViewer: () => ({ viewer: null, isAdmin, loading: false }) }))
// Zoom 17 = road segments + frame dots for admins; legend opened by default.
vi.mock('../hooks', () => ({ useMap: () => ({ viewport: { zoom: 17 }, routePoints: null }) }))
vi.mock('../segments/hooks', () => ({ useRoadSegments: () => ({ segmentsSupported: true }) }))
vi.mock('../screen', () => ({ isCompactScreen: () => false }))

describe('MapLegend photo hint', () => {
  afterEach(cleanup)

  it('never mentions photos to a visitor', () => {
    isAdmin = false
    render(<MapLegend />)
    expect(screen.queryByText(/fotóért/)).not.toBeInTheDocument()
    expect(screen.getByText(/Koppints egy útszakaszra a részletekért/)).toBeInTheDocument()
  })

  it('tells an admin that the dots open the photo', () => {
    isAdmin = true
    render(<MapLegend />)
    expect(screen.getByText(/koppints rájuk a fotóért/)).toBeInTheDocument()
  })
})
