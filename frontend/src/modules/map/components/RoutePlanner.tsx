import { useId, useRef, useState, type PointerEvent } from 'react'
import { ChevronDown, ChevronUp, MapPin, Play, Route, X } from 'lucide-react'
import { useMap } from '../hooks'
import { useViewer } from '../../auth'
import { useRoadSegments } from '../segments/hooks'
import type { RoadSegment } from '../segments/types'
import { isNarrowScreen, useNarrowScreen } from '../screen'
import RouteQualityCard from './RouteQualityCard'
import RouteAlternatives from './RouteAlternatives'
import RoutePeek from './RoutePeek'
import './roadCards.css'

/** Phone bottom-sheet heights; the CSS gives each one its height. */
type SheetSnap = 'peek' | 'half' | 'full'
const SNAPS: SheetSnap[] = ['peek', 'half', 'full']
/** A drag on the grabber shorter than this (px) counts as a tap. */
const DRAG_THRESHOLD_PX = 30

const RoutePlanner = () => {
  const [isOpen, setIsOpen] = useState(() => !isNarrowScreen())
  const id = useId()
  const {
    isPlanningRoute, isAnalyzingRoute, routeAnalysisJobId, error, routePoints,
    routeAlternatives, selectedRouteIndex, selectRouteAlternative, origin,
    destination, pickingLocationFor, job, clearRoute, cancelPickingLocation,
    planRoute, analyzeRoute, setRouteForm, startPickingLocation,
  } = useMap()
  const { isAdmin: canAnalyze } = useViewer()
  const { routeQuality, routeQualityLoading, routeQualityError, focusSegment, refreshRouteQuality } = useRoadSegments()

  // Phone: the planner is a bottom sheet (peek / half / full). The form opens
  // at half height; a freshly planned route drops it to the peek summary so the
  // route stays visible on the map above it.
  const narrow = useNarrowScreen()
  const [snap, setSnap] = useState<SheetSnap>('half')
  const planKey = routeAlternatives ?? routePoints
  const [lastPlan, setLastPlan] = useState(planKey)
  if (planKey !== lastPlan) {
    setLastPlan(planKey)
    if (planKey) setSnap('peek')
  }
  const dragStart = useRef<number | null>(null)
  const dragged = useRef(false)
  const step = (dir: 1 | -1) =>
    setSnap(current => SNAPS[Math.min(SNAPS.length - 1, Math.max(0, SNAPS.indexOf(current) + dir))])
  const onGrabberDown = (event: PointerEvent<HTMLButtonElement>) => {
    dragStart.current = event.clientY
    dragged.current = false
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }
  const onGrabberUp = (event: PointerEvent<HTMLButtonElement>) => {
    if (dragStart.current == null) return
    const dy = event.clientY - dragStart.current
    dragStart.current = null
    if (Math.abs(dy) < DRAG_THRESHOLD_PX) return
    dragged.current = true
    step(dy < 0 ? 1 : -1)
  }
  const onGrabberClick = () => {
    if (dragged.current) { dragged.current = false; return }
    setSnap(current => (current === 'peek' ? 'half' : 'peek'))
  }

  const handleSelectSegment = (segment: RoadSegment) => {
    focusSegment(segment)
    if (isNarrowScreen()) setIsOpen(false)
  }

  const handleClose = () => {
    setIsOpen(false)
    setSnap('half')
    clearRoute()
    cancelPickingLocation()
  }

  const handlePickLocation = (field: 'origin' | 'destination') => {
    if (pickingLocationFor === field) cancelPickingLocation()
    else startPickingLocation(field)
  }

  if (!isOpen) {
    return (
      <button
        type="button"
        className="route-planner-toggle sr-panel sr-icon-btn"
        onClick={() => setIsOpen(true)}
        aria-label="Útvonaltervező megnyitása"
      >
        <Route size={20} aria-hidden="true" />
      </button>
    )
  }

  const selectedRoute = routeAlternatives?.find(route => route.index === selectedRouteIndex)
  const { progress: jobProgress, status: jobStatus, message: jobMessage } =
    job || { progress: 0, status: null, message: null }

  const peek = narrow && snap === 'peek'
  const sizeButton = !narrow
    ? { label: 'Panel összecsukása', title: 'Panel összecsukása (az útvonal megmarad)', icon: <ChevronUp size={20} aria-hidden="true" />, onClick: () => setIsOpen(false) }
    : snap === 'full'
      ? { label: 'Panel kisebbre', title: 'Panel kisebbre', icon: <ChevronDown size={20} aria-hidden="true" />, onClick: () => setSnap('peek') }
      : { label: 'Panel nagyobbra', title: 'Panel nagyobbra', icon: <ChevronUp size={20} aria-hidden="true" />, onClick: () => step(1) }

  return (
    <section
      className={`route-planner sr-panel${narrow ? ' route-planner--sheet' : ''}`}
      data-snap={narrow ? snap : undefined}
      aria-labelledby={id}
    >
      {narrow && (
        <button
          type="button"
          className="route-planner__grabber"
          aria-label={peek ? 'Panel kinyitása' : 'Panel összecsukása'}
          onPointerDown={onGrabberDown}
          onPointerUp={onGrabberUp}
          onPointerCancel={() => { dragStart.current = null }}
          onClick={onGrabberClick}
        >
          <span aria-hidden="true" />
        </button>
      )}
      <header className="route-planner__header">
        <h2 className="sr-title" id={id}><Route size={20} aria-hidden="true" /> Útvonal</h2>
        <div className="route-planner__header-actions">
          <button type="button" className="sr-icon-btn" onClick={sizeButton.onClick}
            title={sizeButton.title} aria-label={sizeButton.label}>
            {sizeButton.icon}
          </button>
          <button type="button" className="sr-icon-btn" onClick={handleClose} aria-label="Bezárás és útvonal törlése">
            <X size={20} aria-hidden="true" />
          </button>
        </div>
      </header>

      {peek ? (
        <RoutePeek
          route={selectedRoute}
          routeCount={routeAlternatives?.length ?? 0}
          quality={routeQuality}
          loading={routeQualityLoading || isPlanningRoute}
          hasRoute={Boolean(routePoints)}
          onExpand={() => setSnap('half')}
        />
      ) : (<>
      {([
        { field: 'origin', value: origin, label: 'Honnan', pickLabel: 'Indulási hely kijelölése a térképen' },
        { field: 'destination', value: destination, label: 'Hová', pickLabel: 'Cél kijelölése a térképen' },
      ] as const).map(({ field, value, label, pickLabel }) => (
        <div className="route-planner__field" key={field}>
          <label className="sr-field">
            {label}
            <input
              className="sr-input"
              value={value}
              onChange={event => setRouteForm({ field, value: event.target.value })}
              placeholder="Cím vagy koordináta"
              disabled={field === 'origin' && isPlanningRoute}
            />
          </label>
          <button
            type="button"
            className="sr-icon-btn"
            onClick={() => handlePickLocation(field)}
            aria-label={pickLabel}
            title={pickLabel}
            aria-pressed={pickingLocationFor === field}
          >
            <MapPin size={20} aria-hidden="true" />
          </button>
        </div>
      ))}

      <button
        type="button"
        className="sr-btn sr-btn--primary sr-btn--block"
        onClick={() => { if (origin && destination) planRoute({ origin, destination }) }}
        disabled={!origin || !destination || isPlanningRoute}
      >
        {isPlanningRoute ? 'Keresés…' : 'Útvonal keresése'}
      </button>

      {routePoints && canAnalyze && (
        <button
          type="button"
          className="sr-btn sr-btn--block"
          onClick={() => { if (origin && destination) analyzeRoute({ origin, destination }) }}
          disabled={isAnalyzingRoute}
        >
          {isAnalyzingRoute ? 'Elemzés folyamatban…' : <><Play size={18} aria-hidden="true" /> Elemzés indítása</>}
        </button>
      )}

      {error && <div role="alert" className="sr-alert">{error}</div>}

      {routeAlternatives && (
        <RouteAlternatives routes={routeAlternatives} selectedIndex={selectedRouteIndex} onSelect={selectRouteAlternative} />
      )}

      {routePoints && (
        <RouteQualityCard
          quality={routeQuality}
          route={selectedRoute}
          loading={routeQualityLoading}
          error={routeQualityError}
          onSelectSegment={handleSelectSegment}
          onRetry={() => refreshRouteQuality(routePoints)}
        />
      )}

      {routeAnalysisJobId && (
        <div className="route-planner__job sr-stat">
          <div className="road-card__row">
            <strong>{jobStatus === 'completed' ? 'Kész!' : 'Folyamatban…'}</strong>
            <strong>{jobProgress}%</strong>
          </div>
          <progress value={jobProgress} max={100} aria-label="Elemzés állapota" />
          <div>{jobMessage || 'Várakozás…'}</div>
          <div className="sr-muted">Azonosító: {routeAnalysisJobId}</div>
        </div>
      )}
      </>)}
    </section>
  )
}

export default RoutePlanner
