import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import MapLayersControl from './MapLayersControl'
import type { MapStyle } from '../baseMaps'

afterEach(cleanup)

function Harness() {
  const [open, setOpen] = useState(false)
  const [mapStyle, setMapStyle] = useState<MapStyle>('light')
  return (
    <MapLayersControl open={open} onOpenChange={setOpen} activeCount={1} mapStyle={mapStyle} onMapStyleChange={setMapStyle}>
      <label><input type="checkbox" /> Közút mérés (IRI)</label>
    </MapLayersControl>
  )
}

describe('MapLayersControl', () => {
  it('starts closed, opens from the labelled button and closes on Escape only', () => {
    const windowEscape = vi.fn()
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') windowEscape() }
    window.addEventListener('keydown', onKey)
    render(<Harness />)
    const button = screen.getByRole('button', { name: 'Térképrétegek (1 bekapcsolva)' })
    expect(button).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('group', { name: 'Térképrétegek' })).toBeNull()

    fireEvent.click(button)
    expect(button).toHaveAttribute('aria-expanded', 'true')
    const popover = screen.getByRole('group', { name: 'Térképrétegek' })
    expect(button).toHaveAttribute('aria-controls', popover.id)
    expect(screen.getByRole('checkbox', { name: 'Közút mérés (IRI)' })).toBeInTheDocument()

    expect(screen.getByRole('group', { name: 'Alaptérkép' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Világos' })).toBeChecked()
    fireEvent.click(screen.getByRole('radio', { name: 'Műhold' }))
    expect(screen.getByRole('radio', { name: 'Műhold' })).toBeChecked()

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('group')).toBeNull()
    expect(button).toHaveFocus()
    expect(windowEscape).not.toHaveBeenCalled()
    window.removeEventListener('keydown', onKey)
  })
})
