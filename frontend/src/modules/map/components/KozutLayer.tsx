import { useEffect, useRef } from 'react'
import { useMap } from 'react-leaflet'
import L from 'leaflet'
import type { Feature, LineString, MultiLineString } from 'geojson'
import { RQI_UNKNOWN, rqiScoreLabelHu } from '../../ui'
import { useKozutState, useKozutViewport } from '../hooks'
import { KOZUT_ATTRIBUTION, kozutColor } from '../kozutStyle'
import { geoJsonToPath, pathMidpoint, streetViewUrl } from '../segments/geometry'
import { SEGMENT_MIN_ZOOM } from '../segments/style'
import { isNarrowScreen } from '../screen'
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
  content.setAttribute('role', 'region')
  content.setAttribute('aria-label', 'Közút-mérés részletei')
  const title = document.createElement('h2')
  title.className = 'sr-title road-card__title'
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
    line.className = 'road-card__dim'
    line.textContent = text
    content.append(line)
  }

  const midpoint = pathMidpoint(geoJsonToPath(geometry))
  if (midpoint) {
    if (embedKey) content.append(createStreetViewPreview(embedKey, midpoint))

    const link = document.createElement('a')
    link.className = 'sr-btn road-link'
    link.textContent = STREET_VIEW_LINK_LABEL
    link.setAttribute('href', streetViewUrl(midpoint.lat, midpoint.lng, midpoint.heading))
    link.setAttribute('target', '_blank')
    link.setAttribute('rel', 'noopener noreferrer')
    content.append(link)
  }
  return content
}

function keepAnchorVisible(map: L.Map, panel: DOMRect, anchor: L.LatLng) {
  const view = map.getContainer().getBoundingClientRect()
  const point = map.latLngToContainerPoint(anchor)
  if (isNarrowScreen()) {
    map.panInside(anchor, { paddingBottomRight: [0, view.bottom - panel.top] })
  } else if (point.y + view.top >= panel.top && point.y + view.top <= panel.bottom) {
    map.panInside(anchor, { paddingBottomRight: [view.right - panel.left, 0] })
  }
}

export function KozutLayer({ interactive, detailOpen, onOpen }: {
  interactive: boolean
  detailOpen?: boolean
  onOpen?: () => void
}) {
  const map = useMap()
  useKozutViewport(map)
  const { segments, grid } = useKozutState()
  const openPopup = useRef<L.Popup | null>(null)

  // Credit the source while any official data (segments or grid) is drawn.
  const hasSegments = segments.length > 0
  const shown = hasSegments || (grid?.cells.length ?? 0) > 0
  useEffect(() => {
    const attribution = map.attributionControl
    if (!shown || !attribution) return
    attribution.addAttribution(KOZUT_ATTRIBUTION)
    return () => { attribution.removeAttribution(KOZUT_ATTRIBUTION) }
  }, [map, shown])

  useEffect(() => {
    if (!interactive || !hasSegments) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && openPopup.current) {
        openPopup.current.close()
        event.preventDefault()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      openPopup.current?.close()
    }
  }, [map, interactive, hasSegments])

  useEffect(() => {
    if (detailOpen) openPopup.current?.close()
  }, [detailOpen])

  useEffect(() => {
    if (segments.length === 0) return
    const embedKey = getStreetViewEmbedKey()
    const container = map.getContainer()
    // A pane outside Leaflet's translated map pane anchors the card to the view.
    if (!map.getPane('kozutDetail')) {
      map.createPane('kozutDetail', container.closest<HTMLElement>('.map-view') ?? container)
    }
    let openLine: L.Layer | undefined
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
          line.bindPopup(() => popup(feature, embedKey), {
            pane: 'kozutDetail',
            className: 'map-kozut-popup sr-panel',
            autoPan: false,
          })
          line.on('popupopen', ({ popup }) => {
            openLine = line
            openPopup.current = popup
            const element = popup.getElement()
            const close = element?.querySelector('.leaflet-popup-close-button')
            if (close) {
              close.setAttribute('aria-label', 'Bezárás')
              close.setAttribute('title', 'Bezárás')
              element?.prepend(close)
            }
            onOpen?.()
            const panel = element?.getBoundingClientRect()
            const anchor = popup.getLatLng()
            if (panel?.width && anchor) keepAnchorVisible(map, panel, anchor)
          })
          line.on('popupclose', ({ popup }) => {
            openLine = undefined
            if (openPopup.current === popup) openPopup.current = null
          })
        }
      },
    }).addTo(map)
    return () => {
      // Keep the popup open when a viewport refresh replaces its line.
      openLine?.unbindPopup()
      layer.remove()
    }
  }, [interactive, map, onOpen, segments])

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
  const notice = status === 'ready' && empty ? 'Itt nincs elérhető Közút-mérés.'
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
