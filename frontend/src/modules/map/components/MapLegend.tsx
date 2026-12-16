import React, { useId, useState } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import { RQI_LEVELS, RQI_MODEL_LEVELS, RQI_UNKNOWN, getRQIColor } from '../../ui'
import { useMap } from '../hooks'
import { useRoadSegments } from '../segments/hooks'
import { layersForZoom, segmentOpacity } from '../segments/style'
import { useViewer } from '../../auth'
import './roadCards.css'

const roadColor = (color: string) => ({ '--road-color': color }) as React.CSSProperties

// Human ratings and grid values can use the full scale. Use a model level for confidence samples.
const SAMPLE_COLOR = getRQIColor(RQI_MODEL_LEVELS[0])

/** A short line sample drawn exactly like the map draws a segment. */
const LineSample: React.FC<{ opacity: number; dashed?: boolean }> = ({ opacity, dashed }) => (
  <svg width="34" height="8" viewBox="0 0 34 8" aria-hidden="true">
    <line
      x1="2"
      y1="4"
      x2="32"
      y2="4"
      stroke={SAMPLE_COLOR}
      strokeWidth="4"
      strokeOpacity={opacity}
      strokeLinecap={dashed ? 'butt' : 'round'}
      strokeDasharray={dashed ? '8 6' : undefined}
    />
  </svg>
)

export const MapLegend: React.FC = () => {
  const { isAdmin } = useViewer()
  const { viewport } = useMap()
  const [open, setOpen] = useState(false)
  const detailsId = useId()
  const { segmentsSupported } = useRoadSegments()
  const layers = layersForZoom(viewport.zoom, segmentsSupported)

  return (
    <aside className="map-legend sr-panel" aria-label="Jelmagyarázat">
      <div className="map-legend__strip">
        <div className="map-legend__chips">
          {RQI_LEVELS.map(level => (
            <span key={level.value} className="sr-chip map-legend__chip" style={roadColor(level.color)}>
              {level.label_hu}
            </span>
          ))}
          <span className="sr-chip map-legend__chip map-legend__chip--unknown" style={roadColor(RQI_UNKNOWN.color)}>
            {RQI_UNKNOWN.label_hu}
          </span>
        </div>
        <button
          type="button"
          className="sr-btn map-legend__toggle"
          aria-expanded={open}
          aria-controls={open ? detailsId : undefined}
          onClick={() => setOpen(!open)}
        >
          Részletek {open ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronUp size={16} aria-hidden="true" />}
        </button>
      </div>

      {open && (
        <div className="map-legend__body" id={detailsId}>
          {layers.segments ? (
            <div data-testid="legend-confidence">
              <strong>Megbízhatóság (vonal)</strong>
              <div className="map-legend__line">
                <LineSample opacity={segmentOpacity(1)} />
                <span>Erős, folytonos: megbízható becslés</span>
              </div>
              <div className="map-legend__line">
                <LineSample opacity={segmentOpacity(0.3)} />
                <span>Halvány: bizonytalanabb</span>
              </div>
              <div className="map-legend__line">
                <LineSample opacity={segmentOpacity(0.15)} dashed />
                <span>Szaggatott: alacsony (kevés vagy ellentmondó kép)</span>
              </div>
              <div>
                {layers.frames && isAdmin
                  ? 'A pontok az egyes képkockák – koppints rájuk a fotóért.'
                  : 'Koppints egy útszakaszra a részletekért.'}
              </div>
            </div>
          ) : (
            <div data-testid="legend-overview">
              {layers.grid
                ? 'Áttekintő nézet: a négyzetek színe a terület átlagos útminősége. Nagyíts rá az egyes utakért.'
                : isAdmin
                  ? 'A pontok az egyes képkockák – koppints rájuk a fotóért.'
                  : 'Koppints egy útszakaszra a részletekért.'}
            </div>
          )}

          <div className="map-legend__attribution">
            Térkép és úthálózat:{' '}
            <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">
              © OpenStreetMap contributors
            </a>
          </div>
        </div>
      )}
    </aside>
  )
}

export default MapLegend
