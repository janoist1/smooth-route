import { useId } from 'react'
import { MAP_STYLE_LABELS, type MapStyle } from '../baseMaps'

interface MapStyleSwitcherProps {
  currentStyle: MapStyle
  onChange: (style: MapStyle) => void
}

export default function MapStyleSwitcher({ currentStyle, onChange }: MapStyleSwitcherProps) {
  const name = useId()

  return (
    <fieldset className="map-layers__styles">
      <legend>Alaptérkép</legend>
      {Object.entries(MAP_STYLE_LABELS).map(([id, label]) => {
        const style = id as MapStyle
        return (
          <label className="map-layers__item" key={style}>
            <input type="radio" name={name} checked={currentStyle === style} onChange={() => onChange(style)} />
            {label}
          </label>
        )
      })}
    </fieldset>
  )
}
