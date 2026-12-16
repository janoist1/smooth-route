import React from 'react'
import { STALE_AFTER_YEARS } from '../captureDate'

interface StaleImageToggleProps {
  enabled: boolean
  onChange: (enabled: boolean) => void
}

// Map filter (a row of the layers popover): dim points whose street-level image
// is older than the threshold, so the user sees where quality may be outdated.
const StaleImageToggle: React.FC<StaleImageToggleProps> = ({ enabled, onChange }) => (
  <label
    className="map-layers__item"
    title={`${STALE_AFTER_YEARS} évnél régebbi felvételeken alapuló becslések halványítása`}
  >
    <input type="checkbox" checked={enabled} onChange={e => onChange(e.target.checked)} />
    Régi felvételek halványítása
  </label>
)

export default StaleImageToggle
