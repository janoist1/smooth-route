import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import { useViewer } from '../../auth'
import { RQI_LEVELS, RQI_UNKNOWN, getRQIColor } from '../../ui'
import { STALE_AFTER_YEARS } from '../captureDate'
import { KOZUT_ATTRIBUTION } from '../kozutStyle'
import type { RoadSegment } from '../segments/types'
import { pathMidpoint, streetViewEmbedUrl, streetViewUrl } from '../segments/geometry'
import type { PathMidpoint } from '../segments/geometry'
import {
  captureStaleness,
  confidenceExplanation,
  confidenceLabelHu,
  formatCaptureRange,
  formatLength,
  formatPercent,
  formatScore,
  highwayLabelHu,
  rqiLabelHu,
  segmentTitle,
} from '../segments/labels'
import { getStreetViewEmbedKey, STREET_VIEW_FLIP_LABEL, STREET_VIEW_LINK_LABEL, STREET_VIEW_TITLE } from '../streetViewEmbed'
import './roadCards.css'

// "5 = kiváló, 1 = nagyon rossz" — read from the canonical scale, best first.
const SCALE_HINT = `${RQI_LEVELS[0].value} = ${RQI_LEVELS[0].label_hu.toLowerCase()}, ${
  RQI_LEVELS[RQI_LEVELS.length - 1].value
} = ${RQI_LEVELS[RQI_LEVELS.length - 1].label_hu.toLowerCase()}`

interface SegmentDetailCardProps {
  segment: RoadSegment
  onClose: () => void
  /** A frame's own card is open: on a phone this sheet steps aside for it. */
  behind?: boolean
}

const CONFIDENCE_STEPS: Record<string, number> = { low: 1, medium: 2, high: 3 }
const iriFormat = new Intl.NumberFormat('hu-HU', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

function StreetViewPreview({ embedKey, midpoint }: { embedKey: string; midpoint: PathMidpoint }) {
  const [reversed, setReversed] = useState(false)
  const { lat, lng, heading } = midpoint
  return (
    <div className="street-view-preview">
      <iframe
        src={streetViewEmbedUrl(embedKey, lat, lng, heading + (reversed ? 180 : 0))}
        title={STREET_VIEW_TITLE}
        loading="lazy"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
      />
      <button type="button" onClick={() => setReversed(value => !value)}>{STREET_VIEW_FLIP_LABEL}</button>
    </div>
  )
}

/**
 * Detail card of one road segment. Pure presentation (everything comes from
 * the segment), with an owner-only shortcut into segment labelling.
 */
const SegmentDetailCard: React.FC<SegmentDetailCardProps> = ({ segment, onClose, behind }) => {
  const { isAdmin, loading } = useViewer()
  const color = getRQIColor(segment.rqi)
  const title = segmentTitle(segment)
  const roadType = highwayLabelHu(segment.highway)
  // The road type is already the title of an unnamed road — don't repeat it.
  const subtitle = [segment.roadName?.trim() ? roadType : null, formatLength(segment.lengthM)]
    .filter(Boolean)
    .join(' · ')

  const steps = CONFIDENCE_STEPS[segment.confidenceLevel] ?? 0
  const staleness = captureStaleness(segment.captureDateMin, segment.captureDateMax)
  const midpoint = pathMidpoint(segment.path)
  const embedKey = getStreetViewEmbedKey()
  const measured = segment.qualitySource === 'kozut'
  const iri = segment.kozutIri == null ? RQI_UNKNOWN.label_hu : `${iriFormat.format(segment.kozutIri)} mm/m`

  return (
    <section
      className={`road-card${behind ? ' road-card--behind' : ''}`}
      aria-label="Útszakasz részletei"
      style={{ '--road-color': color } as React.CSSProperties}>
      <header className="road-card__header">
        <div style={{ minWidth: 0 }}>
          <h2 className="road-card__title">{title}</h2>
          <div className="road-card__subtitle" data-testid="segment-subtitle">
            {subtitle}
          </div>
        </div>
        <button className="road-card__close" onClick={onClose} aria-label="Bezárás">
          ×
        </button>
      </header>

      <div className="road-card__body">
        {/* Quality: class label + the continuous score behind it */}
        <div className="road-card__row" data-testid="segment-quality">
          <span className="road-badge">{rqiLabelHu(segment.rqi)}</span>
          {!measured && segment.score != null && (
            <span className="road-card__dim">
              Pontszám: <span className="road-card__strong">{formatScore(segment.score)}</span>{' '}
              ({SCALE_HINT})
            </span>
          )}
        </div>

        {measured && (
          <div>
            <div>Mérés: Magyar Közút (IRI {iri}, {segment.kozutMeasuredOn ?? 'ismeretlen dátum'})</div>
            <div className="road-card__dim">{KOZUT_ATTRIBUTION}</div>
          </div>
        )}

        {!measured && segment.humanChecked && (
          <div data-testid="segment-human-checked">
            Ember által ellenőrzött ({segment.nHumanLabels} kép)
          </div>
        )}
        {!measured && segment.humanChecked && isAdmin && !loading && segment.modelRqi != null && (
          <div className="road-card__dim" data-testid="segment-model-estimate">
            Modell becslése: {rqiLabelHu(segment.modelRqi)}
            {segment.modelScore != null && ` (${formatScore(segment.modelScore)})`}
          </div>
        )}

        {!measured && !segment.humanChecked && segment.pBad != null && (
          <div data-testid="segment-pbad">
            <div className="road-card__row road-card__dim">
              <span>Rossz út valószínűsége</span>
              <span className="road-card__strong">{formatPercent(segment.pBad)}</span>
            </div>
            <div className="road-meter">
              <div
                style={{
                  width: formatPercent(segment.pBad),
                  background: segment.pBad >= 0.5 ? '#f87171' : '#34d399',
                }}
              />
            </div>
          </div>
        )}

        {!measured && <div data-testid="segment-confidence">
          <div className="road-card__row">
            <span>
              Megbízhatóság:{' '}
              <span className="road-card__strong">
                {confidenceLabelHu(segment.confidenceLevel)}
              </span>{' '}
              <span className="road-card__dim">({formatPercent(segment.confidence)})</span>
            </span>
            <span className="road-confidence-steps" aria-hidden="true">
              {[1, 2, 3].map(step => (
                <span key={step} className={step <= steps ? 'is-on' : undefined} />
              ))}
            </span>
          </div>
          <div className="road-card__dim" style={{ marginTop: 2 }}>
            {segment.humanChecked
              ? 'Az értékelés az útszakasz ember által címkézett képein alapul.'
              : confidenceExplanation(segment.confidenceLevel, segment.nImages, segment.confidenceReason)}
          </div>
        </div>}

        {/* The estimate is as current as the Street View images it is based on. */}
        {!measured && <div>
          <div data-testid="segment-capture">
            Képek készültek:{' '}
            <span
              className="road-card__strong"
              style={staleness === 'all' ? { color: '#fbbf24' } : undefined}>
              {formatCaptureRange(segment.captureDateMin, segment.captureDateMax)}
            </span>
          </div>
          {staleness === 'all' && (
            <div role="note" className="road-note" style={{ marginTop: 8 }}>
              ⚠️ {STALE_AFTER_YEARS} évnél régebbi képek — az út állapota azóta változhatott.
            </div>
          )}
          {staleness === 'some' && (
            <div className="road-card__dim" style={{ marginTop: 4 }} data-testid="segment-partly-stale">
              A képek egy része {STALE_AFTER_YEARS} évnél régebbi.
            </div>
          )}
        </div>}

        {isAdmin && !loading && (!measured || segment.nImages > 0) && (
          <Link className="road-link" to={`/training/quick?segment=${encodeURIComponent(segment.id)}`}>
            Képek címkézése
          </Link>
        )}

        {midpoint && embedKey && (
          <StreetViewPreview key={segment.id} embedKey={embedKey} midpoint={midpoint} />
        )}

        {midpoint && (
          <a
            className="road-link"
            href={streetViewUrl(midpoint.lat, midpoint.lng, midpoint.heading)}
            target="_blank"
            rel="noopener noreferrer">
            <span aria-hidden="true">🛣️</span> {STREET_VIEW_LINK_LABEL}
          </a>
        )}
      </div>
    </section>
  )
}

export default SegmentDetailCard
