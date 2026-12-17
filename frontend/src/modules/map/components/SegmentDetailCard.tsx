import React, { useState } from 'react'
import { ExternalLink, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useViewer } from '../../auth'
import { RQI_UNKNOWN, getRQIColor, rqiTextColor } from '../../ui'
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
  formatScaleScore,
  formatScore,
  highwayLabelHu,
  rqiLabelHu,
  segmentTitle,
} from '../segments/labels'
import { getStreetViewEmbedKey, STREET_VIEW_FLIP_LABEL, PLACE_LINK_LABEL, CAPTURE_PREVIEW_TITLE } from '../streetViewEmbed'
import './roadCards.css'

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
        title={CAPTURE_PREVIEW_TITLE}
        loading="lazy"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
      />
      <button className="sr-btn" type="button" onClick={() => setReversed(value => !value)}>{STREET_VIEW_FLIP_LABEL}</button>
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
      className={`road-card sr-panel${behind ? ' road-card--behind' : ''}`}
      aria-label="Útszakasz részletei">
      <header className="road-card__header">
        <div>
          <h2 className="sr-title road-card__title">{title}</h2>
          <div className="road-card__subtitle" data-testid="segment-subtitle">
            {subtitle}
          </div>
        </div>
        <button type="button" className="sr-icon-btn road-card__close" onClick={onClose} aria-label="Bezárás">
          <X size={20} aria-hidden="true" />
        </button>
      </header>

      <div className="road-card__body">
        {/* Quality: class label + the continuous score behind it */}
        <div className="road-card__row" data-testid="segment-quality">
          <span className="sr-badge" style={{ backgroundColor: color, color: rqiTextColor(color) }}>{rqiLabelHu(segment.rqi)}</span>
          {!measured && segment.score != null && (
            <span className="road-card__dim">
              {formatScaleScore(segment.score)}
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
            Ember által ellenőrzött becslés{isAdmin && ` (${segment.nHumanLabels} kép)`}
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
              <span>Gyengébb állapot valószínűsége</span>
              <span className="road-card__strong">{formatPercent(segment.pBad)}</span>
            </div>
            <div className="road-meter">
              <div style={{ width: `${segment.pBad * 100}%` }} />
            </div>
          </div>
        )}

        {!measured && (
          <>
            <div className="road-card__stats">
              <div className="sr-stat" data-testid="segment-confidence">
                <div className="sr-muted">Megbízhatóság:</div>{' '}
                <strong>{confidenceLabelHu(segment.confidenceLevel)}</strong>{' '}
                <span className="sr-muted">({formatPercent(segment.confidence)})</span>
                <div className="road-confidence-steps" aria-hidden="true">
                  {[1, 2, 3].map(step => (
                    <span key={step} className={step <= steps ? 'is-on' : undefined} />
                  ))}
                </div>
              </div>
              <div className="sr-stat" data-testid="segment-capture">
                <div className="sr-muted">Felvétel ideje:</div>{' '}
                <strong>{formatCaptureRange(segment.captureDateMin, segment.captureDateMax)}</strong>
              </div>
            </div>
            <p className="road-card__dim" data-testid="segment-confidence-explanation">
              {segment.humanChecked
                ? 'A becslést ember is ellenőrizte a fotófelvételeken.'
                : confidenceExplanation(segment.confidenceLevel, segment.nImages, segment.confidenceReason)}
            </p>
            {staleness === 'all' ? (
              <p role="note" className="road-note">
                {STALE_AFTER_YEARS} évnél régebbi képek. Az út állapota azóta változhatott.
              </p>
            ) : (
              <p className="road-card__dim" data-testid="segment-disclaimer">
                Tájékoztató jellegű becslés a felvételek idején látható állapotról.
                {staleness === 'some' && (
                  <span data-testid="segment-partly-stale"> A képek egy része {STALE_AFTER_YEARS} évnél régebbi.</span>
                )}
              </p>
            )}
          </>
        )}

        {isAdmin && !loading && (!measured || segment.nImages > 0) && (
          <Link className="sr-btn road-link" to={`/training/quick?segment=${encodeURIComponent(segment.id)}`}>
            Képek címkézése
          </Link>
        )}

        {/* The live image preview is for insiders: on the public card it would
            look like the input of the estimate (owner, 2026-12-17). */}
        {isAdmin && midpoint && embedKey && (
          <StreetViewPreview key={segment.id} embedKey={embedKey} midpoint={midpoint} />
        )}

        {midpoint && (
          <a
            className="road-card__place-link"
            href={streetViewUrl(midpoint.lat, midpoint.lng, midpoint.heading)}
            target="_blank"
            rel="noopener noreferrer">
            {PLACE_LINK_LABEL} <ExternalLink size={14} aria-hidden="true" />
          </a>
        )}
      </div>
    </section>
  )
}

export default SegmentDetailCard
