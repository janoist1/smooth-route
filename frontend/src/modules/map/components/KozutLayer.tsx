import { useEffect } from 'react'
import { useMap } from 'react-leaflet'
import L from 'leaflet'
import type { Feature, LineString, MultiLineString } from 'geojson'
import { RQI_UNKNOWN, rqiScoreLabelHu } from '../../ui'
import { useKozutState, useKozutViewport } from '../hooks'
import { KOZUT_ATTRIBUTION, kozutColor } from '../kozutStyle'
import { geoJsonToPath, pathMidpoint, streetViewUrl } from '../segments/geometry'
import { SEGMENT_MIN_ZOOM } from '../segments/style'
import { createStreetViewPreview, getStreetViewEmbedKey, STREET_VIEW_LINK_LABEL } from '../streetViewEmbed'
import type { KozutSegment } from '../types'
import QualityGridLayer from './QualityGridLayer'
import './roadCards.css'

const numberFormat = new Intl.NumberFormat('hu-HU', { maximumFractionDigits: 2 })

const measurement = (value: number | null | undefined, unit: string) =>
  value == null ? RQI_UNKNOWN.label_hu : `${numberFormat.format(value)} ${unit}`

function popup({ geometry, properties: segment }: Feature<LineString | MultiLineString, KozutSegment>, embedKey?: string) {
  const content = document.createElement('div')
  content.className = 'kozut-popup'
  const title = document.createElement('strong')
  title.textContent = `${segment.roadNumber} · útszám`
  content.append(title)
  const grade = segment.iriGrade == null ? '' : ` (${rqiScoreLabelHu(segment.iriGrade)})`
  const date = typeof segment.measuredOn === 'string' ? segment.measuredOn : RQI_UNKNOWN.label_hu
  for (const text of [
    `IRI: ${measurement(segment.iri, 'mm/m')}${grade}`,
    `Nyomvályú: ${measurement(segment.rutMm, 'mm')}`,
    `Mérés dátuma: ${date}`,
    KOZUT_ATTRIBUTION,
  ]) {
    const line = document.createElement('div')
    line.textContent = text
    content.append(line)
  }

  const midpoint = pathMidpoint(geoJsonToPath(geometry))
  if (midpoint) {
    if (embedKey) content.append(createStreetViewPreview(embedKey, midpoint))

    const link = document.createElement('a')
    link.className = 'road-link'
    link.textContent = STREET_VIEW_LINK_LABEL
    link.setAttribute('href', streetViewUrl(midpoint.lat, midpoint.lng, midpoint.heading))
    link.setAttribute('target', '_blank')
    link.setAttribute('rel', 'noopener noreferrer')
    content.append(link)
  }
  return content
}

export function KozutLayer({ interactive }: { interactive: boolean }) {
  const map = useMap()
  useKozutViewport(map)
  const { segments, grid } = useKozutState()

  // Credit the source while any official data (segments or grid) is drawn.
  const shown = segments.length > 0 || (grid?.cells.length ?? 0) > 0
  useEffect(() => {
    const attribution = map.attributionControl
    if (!shown || !attribution) return
    attribution.addAttribution(KOZUT_ATTRIBUTION)
    return () => { attribution.removeAttribution(KOZUT_ATTRIBUTION) }
  }, [map, shown])

  useEffect(() => {
    if (segments.length === 0) return
    const embedKey = getStreetViewEmbedKey()
    const features: Feature<LineString | MultiLineString, KozutSegment>[] = segments.map(segment => ({
      type: 'Feature',
      id: segment.id,
      properties: segment,
      // The API emits PostGIS line geometry through the generic JSON scalar.
      geometry: segment.geojson as LineString | MultiLineString,
    }))
    const layer = L.geoJSON<KozutSegment, LineString | MultiLineString>(features, {
      interactive,
      bubblingMouseEvents: false,
      style: feature => ({ color: kozutColor(feature?.properties.iriGrade), weight: 5 }),
      onEachFeature: (feature, line) => {
        if (interactive) {
          line.bindPopup(() => popup(feature, embedKey), embedKey ? { minWidth: 280, maxWidth: 280 } : undefined)
        }
      },
    }).addTo(map)
    return () => { layer.remove() }
  }, [interactive, map, segments])

  return grid && grid.cells.length > 0 ? <QualityGridLayer grid={grid} /> : null
}

export function KozutLayerToggle({
  enabled, onChange, zoom,
}: {
  enabled: boolean
  onChange: (enabled: boolean) => void
  zoom: number
}) {
  const { segments, grid, status } = useKozutState()
  const empty = segments.length === 0 && (grid?.cells.length ?? 0) === 0
  const notice = status === 'error' ? 'A mérések betöltése nem sikerült.'
    : status === 'ready' && empty ? 'Itt nincs elérhető Közút-mérés.'
      : status === 'loading' ? 'Mérések betöltése…'
        : status === 'ready' && zoom < SEGMENT_MIN_ZOOM ? 'Rácsos áttekintés: nagyíts a szakaszokhoz.' : null
  return (
    <div className="kozut-layer-toggle">
      <label className="map-layers__item">
        <input type="checkbox" checked={enabled} onChange={event => onChange(event.target.checked)} />
        Közút mérés (IRI)
      </label>
      {enabled && notice && <div role="status" className="map-layers__note">{notice}</div>}
    </div>
  )
}
