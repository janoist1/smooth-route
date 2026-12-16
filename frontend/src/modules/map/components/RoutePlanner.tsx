import { useId, useState } from 'react'
import { ChevronUp, MapPin, Play, Route, X } from 'lucide-react'
import { useMap } from '../hooks'
import { useViewer } from '../../auth'
import { useRoadSegments } from '../segments/hooks'
import type { RoadSegment } from '../segments/types'
import { isNarrowScreen } from '../screen'
import RouteQualityCard from './RouteQualityCard'
import RouteAlternatives from './RouteAlternatives'
import './roadCards.css'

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

  const handleSelectSegment = (segment: RoadSegment) => {
    focusSegment(segment)
    if (isNarrowScreen()) setIsOpen(false)
  }

  const handleClose = () => {
    setIsOpen(false)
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

  return (
    <section className="route-planner sr-panel" aria-labelledby={id}>
      <header className="route-planner__header">
        <h2 className="sr-title" id={id}><Route size={20} aria-hidden="true" /> Útvonal</h2>
        <div className="route-planner__header-actions">
          <button type="button" className="sr-icon-btn" onClick={() => setIsOpen(false)}
            title="Panel összecsukása (az útvonal megmarad)" aria-label="Panel összecsukása">
            <ChevronUp size={20} aria-hidden="true" />
          </button>
          <button type="button" className="sr-icon-btn" onClick={handleClose} aria-label="Bezárás és útvonal törlése">
            <X size={20} aria-hidden="true" />
          </button>
        </div>
      </header>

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
    </section>
  )
}

export default RoutePlanner
