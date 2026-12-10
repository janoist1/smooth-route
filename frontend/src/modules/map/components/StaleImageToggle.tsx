import React from 'react'
import { STALE_AFTER_YEARS } from '../captureDate'

interface StaleImageToggleProps {
  enabled: boolean
  onChange: (enabled: boolean) => void
}

// Map filter (a row of the layers popover): dim points whose Street View image
// is older than the threshold, so the user sees where quality may be outdated.
const StaleImageToggle: React.FC<StaleImageToggleProps> = ({ enabled, onChange }) => (
  <label
    className="map-layers__item"
    title={`${STALE_AFTER_YEARS} évnél régebbi Street View-képből becsült pontok halványítása`}
  >
    <input type="checkbox" checked={enabled} onChange={e => onChange(e.target.checked)} />
    Régi képek halványítása (&gt;{STALE_AFTER_YEARS} év)
  </label>
)

export default StaleImageToggle
