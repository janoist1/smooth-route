import React, { useEffect, useId, useRef } from 'react'
import { Layers } from 'lucide-react'
import type { MapStyle } from '../baseMaps'
import MapStyleSwitcher from './MapStyleSwitcher'

interface MapLayersControlProps {
  mapStyle: MapStyle
  onMapStyleChange: (style: MapStyle) => void
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Number of optional overlays switched on (shown as a badge). */
  activeCount: number
  children?: React.ReactNode
}

/**
 * Small layers button over the map; opens a compact popover with the optional
 * base maps and overlay checkboxes. Closed by default so the map stays clean. Escape closes
 * it and returns focus to the button.
 */
const MapLayersControl: React.FC<MapLayersControlProps> = ({ mapStyle, onMapStyleChange, open, onOpenChange, activeCount, children }) => {
  const popoverId = useId()
  const buttonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      // Close only the popover, not the map's open card (window listener).
      event.stopPropagation()
      onOpenChange(false)
      buttonRef.current?.focus()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, onOpenChange])

  const label = activeCount > 0 ? `Térképrétegek (${activeCount} bekapcsolva)` : 'Térképrétegek'
  return (
    <div className="map-layers">
      <button
        ref={buttonRef}
        type="button"
        className="map-layers__button sr-panel sr-icon-btn"
        aria-label={label}
        title={label}
        aria-expanded={open}
        aria-controls={open ? popoverId : undefined}
        data-active={activeCount > 0 || undefined}
        onClick={() => onOpenChange(!open)}
      >
        <Layers size={20} aria-hidden="true" />
        {activeCount > 0 && <span className="map-layers__badge" aria-hidden="true">{activeCount}</span>}
      </button>
      {open && (
        <div id={popoverId} className="map-layers__popover sr-panel" role="group" aria-label="Térképrétegek">
          <MapStyleSwitcher currentStyle={mapStyle} onChange={onMapStyleChange} />
          {children}
        </div>
      )}
    </div>
  )
}

export default MapLayersControl
