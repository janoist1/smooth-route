import React from 'react'
import { extraDurationLabel, formatDuration, type RouteAlternative } from '../alternatives'
import { formatKm, formatPercent } from '../segments/labels'
import { summarizeRouteQuality } from '../segments/routeSummary'
import RouteQualityBar from './RouteQualityBar'

interface RouteAlternativesProps {
  routes: RouteAlternative[]
  selectedIndex: number | null
  onSelect: (index: number) => void
}

const RouteAlternatives: React.FC<RouteAlternativesProps> = ({ routes, selectedIndex, onSelect }) => {
  if (routes.length < 2) return null
  const fastest = routes.find(route => route.isFastest)
  const ordered = [...routes].sort((a, b) => Number(b.smoothestConfident) - Number(a.smoothestConfident))

  return (
    <section className="route-alternatives" aria-label="Útvonal-változatok">
      {ordered.map(route => {
        const summary = summarizeRouteQuality(route.quality)
        const extra = extraDurationLabel(route, fastest)
        const name = route.summary || (route.isSmoothest || route.isFastest ? '' : 'Másik útvonal')
        return (
          <button
            key={route.index}
            type="button"
            className="route-alternative"
            onClick={() => onSelect(route.index)}
            aria-pressed={route.index === selectedIndex}
            data-testid={`route-alt-${route.index}`}
          >
            <span className="route-alternative__heading">
              {name && <strong className="sr-title">{name}</strong>}
              {route.isSmoothest && (
                <span className="route-alternative__tag"
                  title={route.smoothestConfident ? undefined : `Kevés adat: az útvonal ${formatPercent(route.coverage)}-áról van becslés`}>
                  {route.smoothestConfident ? 'Legsimább' : 'Legsimább?'}
                </span>
              )}
              {route.isFastest && <span className="route-alternative__tag">Leggyorsabb</span>}
            </span>
            <span className="route-alternative__metrics">
              {formatDuration(route.durationS)} · {formatKm(route.distanceM)}{extra && ` · ${extra}`}
            </span>
            <RouteQualityBar summary={summary} decorative />
            <span className="road-card__dim">
              {summary.hasData ? `Átlag: ${summary.meanLabel}` : 'Nincs minőségi adat'} · {formatPercent(route.coverage)} felmérve
            </span>
          </button>
        )
      })}
      <p className="road-card__dim">Gyorsabb utakon a gyengébb burkolat nagyobb súllyal számít.</p>
    </section>
  )
}

export default RouteAlternatives
