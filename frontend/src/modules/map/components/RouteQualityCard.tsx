import React from 'react'
import { getRQIColor, RQI_UNKNOWN, rqiTextColor } from '../../ui'
import { formatDuration, type RouteAlternative } from '../alternatives'
import type { RoadSegment, RouteQuality } from '../segments/types'
import {
  formatKm,
  formatLength,
  formatPercent,
  formatScore,
  rqiLabelHu,
  segmentTitle,
} from '../segments/labels'
import { summarizeRouteQuality } from '../segments/routeSummary'
import RouteQualityBar from './RouteQualityBar'
import './roadCards.css'

interface RouteQualityCardProps {
  quality: RouteQuality | null
  route?: Pick<RouteAlternative, 'summary' | 'durationS'>
  loading: boolean
  error: string | null
  /** A "worst segment" was clicked: show it on the map. */
  onSelectSegment: (segment: RoadSegment) => void
  onRetry?: () => void
}

/** How many of the worst segments the compact card lists. */
const MAX_WORST = 5

const roadColor = (color: string) => ({ '--road-color': color }) as React.CSSProperties

/**
 * Compact quality summary of the planned route: length, measured share, a
 * stacked bar of the length per quality class, the length-weighted average
 * and the worst segments. Pure presentation — numbers come from
 * summarizeRouteQuality.
 */
const RouteQualityCard: React.FC<RouteQualityCardProps> = ({
  quality,
  route,
  loading,
  error,
  onSelectSegment,
  onRetry,
}) => {
  if (loading) {
    return (
      <section className="route-quality" aria-label="Útvonal minősége" aria-busy="true">
        <h3 className="sr-title route-quality__title">Útvonal minősége</h3>
        <div className="road-card__dim">Útminőség számítása…</div>
      </section>
    )
  }

  if (error) {
    return (
      <section className="route-quality" aria-label="Útvonal minősége">
        <h3 className="sr-title route-quality__title">Útvonal minősége</h3>
        <div role="alert" className="sr-alert">
          Az útvonal minősége most nem érhető el.
        </div>
        {onRetry && <button type="button" className="sr-btn" onClick={onRetry}>Újrapróbálás</button>}
      </section>
    )
  }

  if (!quality) return null

  const summary = summarizeRouteQuality(quality)
  const worst = (quality.worstSegments ?? []).slice(0, MAX_WORST)

  return (
    <section className="route-quality" aria-label="Útvonal minősége">
      <h3 className="sr-title route-quality__title">Útvonal minősége</h3>
      {route && (
        <div className="road-card__dim">
          {route.summary && `${route.summary} · `}{formatDuration(route.durationS)}
        </div>
      )}

      <div className="route-quality__stats">
        <div className="sr-stat" data-testid="route-total">
          <div className="route-quality__stat-value">{formatKm(summary.totalLengthM)}</div>
          <div className="road-card__dim">teljes hossz</div>
        </div>
        <div className="sr-stat" data-testid="route-coverage">
          <div className="route-quality__stat-value">{formatPercent(summary.coverage)}</div>
          <div className="road-card__dim">
            felmérve{summary.hasData ? ` (${formatKm(summary.coveredLengthM)})` : ''}
          </div>
        </div>
      </div>

      <RouteQualityBar summary={summary} />

      {!summary.hasData ? (
        <div className="route-quality__empty" role="status">
          <strong>Nincs adat erre az útvonalra.</strong>
          <div className="road-card__dim">
            Az útvonal menti utakról még nincs értékelésünk.
          </div>
        </div>
      ) : (
        <>
          <ul className="route-quality__legend">
            {summary.classes
              .filter(c => c.lengthM > 0)
              .map(c => (
                <li key={c.rqi} data-testid={`route-class-${c.key}`}>
                  <span className="route-quality__dot" style={roadColor(c.color)} />
                  {c.label} {formatKm(c.lengthM)}
                </li>
              ))}
            {summary.unknownShare > 0.005 && (
              <li data-testid="route-class-unknown">
                <span className="route-quality__dot" style={roadColor(RQI_UNKNOWN.color)} />
                {RQI_UNKNOWN.label_hu} {formatPercent(summary.unknownShare)}
              </li>
            )}
          </ul>

          <div data-testid="route-mean">
            Átlagos minőség:{' '}
            <span
              className="sr-badge"
              data-testid="route-mean-badge"
              style={{ backgroundColor: summary.meanColor, color: rqiTextColor(summary.meanColor) }}>
              {summary.meanLabel}
            </span>{' '}
            <span className="road-card__dim">({formatScore(summary.meanScore)}, hosszal súlyozva)</span>
          </div>

          {summary.lowCoverage && (
            <div role="note" className="road-note">
              Az útvonalnak csak kis része felmért — az átlag csak erre a részre vonatkozik.
            </div>
          )}

          {worst.length > 0 && (
            <div>
              <div className="road-card__dim">
                Figyelmet érdemlő szakaszok
              </div>
              <ul className="route-quality__worst">
                {worst.map(segment => (
                  <li key={segment.id}>
                    <button
                      type="button"
                      style={roadColor(getRQIColor(segment.rqi))}
                      title="Megmutatás a térképen"
                      onClick={() => onSelectSegment(segment)}>
                      <span className="route-quality__worst-name">{segmentTitle(segment)}</span>
                      <span className="road-card__dim">{formatLength(segment.lengthM)}</span>
                      <span className="road-card__strong">{rqiLabelHu(segment.rqi)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
      <p className="road-card__dim" data-testid="route-disclaimer">Tájékoztató jellegű becslés.</p>
    </section>
  )
}

export default RouteQualityCard
