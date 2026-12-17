import { rqiTextColor } from '../../ui'
import { formatDuration, type RouteAlternative } from '../alternatives'
import { formatKm } from '../segments/labels'
import { summarizeRouteQuality } from '../segments/routeSummary'
import type { RouteQuality } from '../segments/types'
import RouteQualityBar from './RouteQualityBar'

interface RoutePeekProps {
  route?: Pick<RouteAlternative, 'durationS' | 'distanceM' | 'summary'>
  routeCount: number
  quality: RouteQuality | null
  loading: boolean
  hasRoute: boolean
  onExpand: () => void
}

/**
 * Phone bottom sheet, collapsed: one tappable line with the planned route's
 * time, length and average quality, or a prompt to plan one.
 */
export default function RoutePeek({ route, routeCount, quality, loading, hasRoute, onExpand }: RoutePeekProps) {
  if (!hasRoute) {
    return (
      <button type="button" className="route-peek" onClick={onExpand}>
        <span className="route-peek__line">
          <strong>{loading ? 'Útvonal keresése…' : 'Honnan hová mennél?'}</strong>
          <span className="route-peek__more">Tervezés</span>
        </span>
      </button>
    )
  }

  const summary = quality ? summarizeRouteQuality(quality) : null
  const length = route?.distanceM ?? summary?.totalLengthM
  const facts = [route ? formatDuration(route.durationS) : null, length ? formatKm(length) : null].filter(Boolean)
  return (
    <button type="button" className="route-peek" onClick={onExpand} aria-label="Útvonal részletei">
      <span className="route-peek__line">
        <strong>{facts.join(' · ') || 'Útvonal'}</strong>
        {summary?.hasData && (
          <span className="sr-badge" style={{ backgroundColor: summary.meanColor, color: rqiTextColor(summary.meanColor) }}>
            {summary.meanLabel}
          </span>
        )}
        <span className="route-peek__more">{routeCount > 1 ? `${routeCount} változat` : 'Részletek'}</span>
      </span>
      {summary ? <RouteQualityBar summary={summary} decorative />
        : <span className="road-card__dim">{loading ? 'Útminőség számítása…' : 'Nincs minőségi adat'}</span>}
    </button>
  )
}
