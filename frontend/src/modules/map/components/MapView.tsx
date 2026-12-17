import React, { useEffect, useRef, useState } from 'react'
import { MapContainer, TileLayer, CircleMarker, Polyline, useMapEvents, ZoomControl } from 'react-leaflet'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { useKozutState, useMap } from '../hooks'
import { useRoadSegments } from '../segments/hooks'
import { layersForZoom, segmentWeight } from '../segments/style'
import { pathMidpoint } from '../segments/geometry'
import type { Bounds, RoadSegment } from '../segments/types'
import { isNarrowScreen } from '../screen'
import PointDetailCard from './PointDetailCard'
import { useViewer } from '../../auth'
import { useResearchAccess } from '../../research'
import SegmentDetailCard from './SegmentDetailCard'
import SegmentLayer from './SegmentLayer'
import { KozutLayer, KozutLayerToggle } from './KozutLayer'
import RoutePlanner from './RoutePlanner'

import { MAP_COLORS, getRQIColor, resolveRqi } from '../../ui'
import { useRqiDisplaySource } from '../../settings/hooks'
import QualityGridLayer from './QualityGridLayer'
import StaleImageToggle from './StaleImageToggle'
import MapLayersControl from './MapLayersControl'
import { DEFAULT_LAYER_PREFS, loadLayerPrefs, saveLayerPrefs, type LayerPrefs } from '../layerPrefs'
import { BASE_MAPS } from '../baseMaps'
import { routingAttribution } from '../routingAttribution'
import { isStaleCapture } from '../captureDate'

const MapEvents = ({
  onMove,
}: {
  onMove: (bbox: number[], center: [number, number], zoom: number) => void
}) => {
  const map = useMapEvents({
    moveend: () => {
      const bounds = map.getBounds()
      const bbox = [bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()]
      const center = map.getCenter()
      onMove(bbox, [center.lat, center.lng], map.getZoom())
    },
  })

  return null
}

// Controller to sync Redux -> Map (Guard against infinite loops)
const MapController = ({ viewport }: { viewport: { center: [number, number]; zoom: number } }) => {
  const map = useMapEvents({})

  useEffect(() => {
    const currentCenter = map.getCenter()
    const currentZoom = map.getZoom()

    const latDiff = Math.abs(currentCenter.lat - viewport.center[0])
    const lngDiff = Math.abs(currentCenter.lng - viewport.center[1])
    const zoomDiff = Math.abs(currentZoom - viewport.zoom)

    // Only update if difference is significant (precision issue protection)
    // Increased tolerance to 0.0005 (~50m) to prevent fighting with URL updates
    if (latDiff > 0.0005 || lngDiff > 0.0005 || zoomDiff > 0.5) {
      map.setView(viewport.center, viewport.zoom)
    }
  }, [viewport, map])

  return null
}

const MapClickHandler = () => {
    const { pickingLocationFor, updatePickedLocation } = useMap()
    const map = useMapEvents({
        click: (e) => {
            if (pickingLocationFor) {
                updatePickedLocation({ lat: e.latlng.lat, lng: e.latlng.lng })
            }
        }
    })
    
    useEffect(() => {
        if (pickingLocationFor) {
            map.getContainer().style.cursor = 'crosshair'
        } else {
            map.getContainer().style.cursor = ''
        }
    }, [pickingLocationFor, map])
    
    return null
}

// Fits the map to a segment when the route summary asks for it (one-shot
// request from the store; `seq` tells repeated requests apart).
const SegmentFocusController = ({
  focus,
  selected,
}: {
  focus: { bounds: Bounds; seq: number } | null
  selected: RoadSegment | null
}) => {
  const map = useMapEvents({})
  // Start at the current seq: a request already handled before this mount
  // (e.g. navigating away and back) must not move the map again.
  const handledSeq = useRef(focus?.seq ?? 0)

  // Phone: the segment card is a bottom sheet. A segment tapped in the lower
  // part of the map would end up under it, so slide it into the free area.
  useEffect(() => {
    if (!selected || !isNarrowScreen()) return
    if (focus && focus.seq !== handledSeq.current) return // a fit is about to run instead
    const mid = pathMidpoint(selected.path)
    if (!mid) return
    const height = map.getSize().y
    const y = map.latLngToContainerPoint([mid.lat, mid.lng]).y
    if (y > height * 0.36) map.panBy([0, Math.round(y - height * 0.22)])
  }, [selected, focus, map])

  useEffect(() => {
    if (!focus || focus.seq === handledSeq.current) return
    handledSeq.current = focus.seq
    const size = map.getSize()
    const narrow = isNarrowScreen()
    // Keep the segment clear of what covers the map: the bottom sheet on a
    // phone; the route planner (left) and the segment card (right) on a
    // screen wide enough to leave room between them.
    const sidePanels = !narrow && size.x >= 1000
    map.fitBounds(focus.bounds, {
      paddingTopLeft: [sidePanels ? 400 : 40, 90],
      paddingBottomRight: [sidePanels ? 360 : 40, narrow ? Math.round(size.y * 0.6) : 60],
      maxZoom: 17,
    })
  }, [focus, map])

  return null
}

/**
 * Bring a freshly planned route (all its alternatives) into view, clear of the
 * planner: the left panel on a wide screen, the bottom sheet's peek on a phone.
 * Picking another alternative does not move the map.
 */
const RouteFit = ({ planKey, points }: { planKey: unknown; points: [number, number][] }) => {
  const map = useMapEvents({})
  const handled = useRef(planKey)
  useEffect(() => {
    if (planKey === handled.current) return
    handled.current = planKey
    if (!planKey || points.length < 2) return
    const size = map.getSize()
    const narrow = isNarrowScreen()
    const sidePanel = !narrow && size.x >= 800
    map.fitBounds(L.latLngBounds(points), {
      paddingTopLeft: [sidePanel ? 390 : 32, 96],
      paddingBottomRight: [narrow ? 32 : 72, narrow ? 240 : 96],
      maxZoom: 16,
    })
  }, [planKey, points, map])
  return null
}

interface MapViewProps {
  onTrain: (id: string | number) => void
  onMapMove: (bbox: number[], center: [number, number], zoom: number) => void
}

const MapView: React.FC<MapViewProps> = ({ onTrain, onMapMove }) => {
  const {
    points,
    grid,
    loading,
    roadDataRequest,
    fetchGrid,
    fetchPoints,
    fetchKozutSegments,
    selectPoint,
    selectedPointDetail,
    loadingDetail,
    viewport,
    routePoints,
    routeAlternatives,
    selectedRouteIndex,
    selectRouteAlternative,
    pickingLocationFor,
  } = useMap()
  const {
    segments,
    segmentsLoading,
    segmentsError,
    retrySegments,
    segmentsEmpty,
    segmentsSupported,
    selectedSegment,
    segmentFrames,
    segmentFocus,
    selectSegment,
  } = useRoadSegments()
  const { isAdmin, viewer } = useViewer()
  // The national Közút layer: research participants (valid code) and admins
  // (signed in live; any admin on the local full backend).
  const research = useResearchAccess()
  const canViewKozut = research?.active === true || (isAdmin && viewer?.canViewKozut === true)
  // Optional overlays + the layers popover, remembered per browser.
  const [layerPrefs, setLayerPrefs] = useState<LayerPrefs>(loadLayerPrefs)
  const updateLayerPrefs = (patch: Partial<LayerPrefs>) => setLayerPrefs(prev => ({ ...prev, ...patch }))
  useEffect(() => saveLayerPrefs(layerPrefs), [layerPrefs])
  // Public visitors get one map: no layers button, the default light base
  // map, no overlays (owner, 2026-12-17). Insiders keep the switches.
  const showLayersControl = isAdmin || canViewKozut
  const showKozut = layerPrefs.kozut
  const dimStale = showLayersControl && layerPrefs.dimStale
  const mapStyle = showLayersControl ? layerPrefs.mapStyle : DEFAULT_LAYER_PREFS.mapStyle
  const mapRef = useRef<L.Map>(null)
  const { status: kozutStatus } = useKozutState()
  // One canvas for every vector layer (segments, dots, route). The tolerance
  // widens the hit area so thin road lines can be tapped on a phone.
  const [renderer] = useState(() => L.canvas({ padding: 0.5, tolerance: 6 }))

  const displaySource = useRqiDisplaySource()

  // Which layers this zoom shows: grid (overview) -> road segments -> + frame dots.
  const layers = layersForZoom(viewport.zoom, segmentsSupported)
  // Below the dot zoom, frames only appear around the selected segment.
  // Frame dots open the photo card: insiders only (owner, 2026-12-02). The
  // public map shows road segments; we do not show photos to visitors.
  const dots = !isAdmin ? []
    : layers.frames ? points : layers.segments && selectedSegment ? segmentFrames : []
  const pointCardOpen = isAdmin && Boolean(selectedPointDetail || loadingDetail)
  const frameRoadName = selectedPointDetail && selectedSegment
    && segmentFrames.some(frame => frame.id === selectedPointDetail.id)
    ? selectedSegment.roadName?.trim()
    : undefined
  const showStaleToggle = dots.length > 0 || (layers.segments && segments.length > 0)

  const dismissDetails = React.useCallback(() => {
    selectPoint(null)
    selectSegment(null)
  }, [selectPoint, selectSegment])

  // Keyboard: Escape closes the open card (point card first, then segment).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      if (pointCardOpen) selectPoint(null)
      else if (selectedSegment) selectSegment(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [pointCardOpen, selectedSegment, selectPoint, selectSegment])

  // Share the segment canvas so alternative clicks still work where they
  // diverge from roads. Keep the route band below the quality-coloured paths.
  const routeRef = useRef<L.Polyline | null>(null)
  const altLinesRef = useRef(new Map<number, L.Polyline>())
  useEffect(() => {
    routeRef.current?.bringToBack()
    altLinesRef.current.forEach(line => line.bringToBack())
  })

  const viewportRequestVisible =
    (roadDataRequest?.layer === 'grid' && layers.grid) ||
    (roadDataRequest?.layer === 'frames' && layers.frames && isAdmin)
  const roadDataLoading = (viewportRequestVisible && loading) || (layers.segments && segmentsLoading)
  const segmentLoadFailed = layers.segments && Boolean(segmentsError)
  const viewportLoadFailed = viewportRequestVisible && roadDataRequest?.failed
  const kozutLoadFailed = canViewKozut && showKozut && kozutStatus === 'error'
  const retryViewport = (layer: 'grid' | 'frames' | 'kozut') => {
    const map = mapRef.current
    if (!map) return
    const bounds = map.getBounds()
    const bbox = [bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()]
    const query = { bbox, zoom: map.getZoom() }
    if (layer === 'grid') fetchGrid(query)
    else if (layer === 'frames') fetchPoints(bbox)
    else fetchKozutSegments(query)
  }

  return (
    <div className="map-view">
      <MapContainer
        ref={mapRef}
        center={viewport.center}
        zoom={viewport.zoom}
        preferCanvas={true}
        renderer={renderer}
        zoomControl={false}>
        <ZoomControl position="bottomright" zoomInTitle="Nagyítás" zoomOutTitle="Kicsinyítés" />
        {/* Keyed by style: the recolouring className is fixed when a layer is created. */}
        <TileLayer
          key={mapStyle}
          attribution={BASE_MAPS[mapStyle].attribution}
          url={BASE_MAPS[mapStyle].url}
          maxZoom={BASE_MAPS[mapStyle].maxZoom}
          className={BASE_MAPS[mapStyle].className}
        />
        <MapEvents onMove={onMapMove} />
        <MapController viewport={viewport} />
        <MapClickHandler />

        <SegmentFocusController focus={segmentFocus} selected={selectedSegment} />

        {routeAlternatives
          ?.filter(r => r.index !== selectedRouteIndex)
          .map(r => (
            <Polyline
              key={`alt-${r.index}`}
              ref={line => {
                if (line) altLinesRef.current.set(r.index, line)
                else altLinesRef.current.delete(r.index)
              }}
              positions={r.points}
              eventHandlers={{ click: () => {
                if (!pickingLocationFor) selectRouteAlternative(r.index)
              } }}
              pathOptions={{ color: MAP_COLORS.routeAlt, weight: 6, opacity: 0.8, lineCap: 'round' }}
            />
          ))}

        <RouteFit
          planKey={routeAlternatives ?? routePoints}
          points={routeAlternatives ? routeAlternatives.flatMap(r => r.points) : routePoints ?? []}
        />

        {routePoints && (
          <Polyline
            ref={routeRef}
            positions={routePoints}
            attribution={routingAttribution(routeAlternatives?.find(r => r.index === selectedRouteIndex)?.provider)}
            interactive={false}
            pathOptions={{
              color: MAP_COLORS.route,
              weight: layers.segments ? segmentWeight(viewport.zoom) + 8 : 6,
              opacity: 0.85,
              lineCap: 'round',
            }}
          />
        )}

        {/* Zoomed-out overview: road-quality grid (colour = average RQI). */}
        {layers.grid && grid && grid.cells.length > 0 && <QualityGridLayer grid={grid} />}

        {/* Roads as coloured segments (colour = quality, strength = confidence). */}
        {layers.segments && (
          <SegmentLayer
            segments={segments}
            zoom={viewport.zoom}
            selected={selectedSegment}
            dimStale={dimStale}
            interactive={!pickingLocationFor}
            onSelect={selectSegment}
          />
        )}

        {canViewKozut && showKozut && (
          <KozutLayer
            interactive={!pickingLocationFor}
            detailOpen={Boolean(selectedSegment) || pointCardOpen}
            onOpen={dismissDetails}
          />
        )}

        {/* Frame dots: the whole viewport at street level, otherwise only the
            frames of the selected segment. */}
        {dots.map((point) => {
          const { score } = resolveRqi(point, displaySource)
          const faded = dimStale && isStaleCapture(point.capture_date)

          return (
            <CircleMarker
              key={point.id}
              center={[point.latitude, point.longitude]}
              radius={layers.segments ? 5 : 6}
              pathOptions={{
                // On top of a same-coloured road line a dot needs a dark rim.
                color: layers.segments ? MAP_COLORS.casing : getRQIColor(score),
                fillColor: getRQIColor(score),
                fillOpacity: faded ? 0.12 : layers.segments ? 0.95 : 0.7,
                opacity: faded ? 0.25 : 1,
                weight: layers.segments ? 1.5 : 1,
              }}
              eventHandlers={{
                click: () => {
                  if (!pickingLocationFor) selectPoint(point.id)
                },
              }}
            />
          )
        })}
      </MapContainer>

      <RoutePlanner />

      {showLayersControl && <MapLayersControl
        mapStyle={mapStyle}
        onMapStyleChange={style => updateLayerPrefs({ mapStyle: style })}
        open={layerPrefs.open}
        onOpenChange={open => updateLayerPrefs({ open })}
        activeCount={(canViewKozut && showKozut ? 1 : 0) + (showStaleToggle && dimStale ? 1 : 0)}
      >
        {canViewKozut && (
          <KozutLayerToggle enabled={showKozut} onChange={kozut => updateLayerPrefs({ kozut })} zoom={viewport.zoom} />
        )}
        {showStaleToggle && (
          <StaleImageToggle enabled={dimStale} onChange={value => updateLayerPrefs({ dimStale: value })} />
        )}
      </MapLayersControl>}

      {/* Both detail cards share the same slot. A frame takes priority when open. */}
      {selectedSegment && (
        <SegmentDetailCard
          segment={selectedSegment}
          onClose={() => selectSegment(null)}
          behind={pointCardOpen}
        />
      )}

      {/* Frame detail. Keyed on the loaded detail (not on the viewport list):
          a frame of the selected segment is not part of that list. */}
      {pointCardOpen && (
        <PointDetailCard
          detail={selectedPointDetail}
          roadName={frameRoadName}
          loading={loadingDetail}
          onClose={() => selectPoint(null)}
          onTrain={onTrain}
        />
      )}

      <div className="map-notices">
        {segmentLoadFailed && (
          <MapLoadError message="Az útszakaszok betöltése nem sikerült." onRetry={retrySegments} />
        )}
        {viewportLoadFailed && (
          <MapLoadError
            message={roadDataRequest.layer === 'grid'
              ? 'Az útminőségi áttekintés betöltése nem sikerült.'
              : 'A felvételek betöltése nem sikerült.'}
            onRetry={() => retryViewport(roadDataRequest.layer)}
          />
        )}
        {kozutLoadFailed && (
          <MapLoadError message="A mérések betöltése nem sikerült." onRetry={() => retryViewport('kozut')} />
        )}
        {roadDataLoading && (
          <div className="map-notice sr-panel" role="status">
            <span className="map-notice__spinner" aria-hidden="true" />
            Útadatok betöltése…
          </div>
        )}
        {layers.segments && segmentsEmpty && !roadDataLoading && !viewportLoadFailed && !kozutLoadFailed && (
          <div className="map-notice sr-panel" role="status">
            Erről a környékről még nincs értékelésünk.
          </div>
        )}
      </div>
    </div>
  )
}

function MapLoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="map-notice--error sr-panel">
      <div role="alert">{message}</div>
      <button type="button" className="sr-btn" onClick={onRetry}>Újrapróbálás</button>
    </div>
  )
}

export default MapView
