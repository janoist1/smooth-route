import { useState } from 'react'
import { Camera, X } from 'lucide-react'
import type { RoadPointDetail } from '../types'
import { resolveRqi, rqiScoreLabelHu, rqiTextColor } from '../../ui'
import { useRqiDisplaySource } from '../../settings/hooks'
import { useViewer } from '../../auth'
import { formatCaptureAge, formatCaptureDate, isStaleCapture, STALE_AFTER_YEARS } from '../captureDate'
import { formatPercent, formatScaleScore } from '../segments/labels'
import { rqiClassColor } from '../segments/routeSummary'
import { CAPTURE_LINK_LABEL } from '../streetViewEmbed'
import './roadCards.css'

interface PointDetailCardProps {
  detail: RoadPointDetail | null
  roadName?: string
  loading: boolean
  onClose: () => void
  onTrain: (id: string | number) => void
}

export default function PointDetailCard({ detail, roadName, loading, onClose, onTrain }: PointDetailCardProps) {
  const { isAdmin } = useViewer()
  const displaySource = useRqiDisplaySource()
  const [failedImage, setFailedImage] = useState<string | null>(null)

  if (!loading && !detail) return null

  const { score, model, label } = resolveRqi(detail ?? {}, displaySource)
  const color = rqiClassColor(score)
  const imgUrl = detail?.image_path || detail?.image_url
  const captureAge = formatCaptureAge(detail?.capture_date)
  const staleCapture = isStaleCapture(detail?.capture_date)
  const badProbability = model === 'dino' ? detail?.dino_p_bad : undefined

  return (
    <section className="sr-panel road-card road-card--point" aria-label="Felvétel részletei" aria-busy={loading}>
      <header className="road-card__header">
        <div>
          <h2 className="sr-title road-card__title">{roadName || 'Útfelület'}</h2>
          {isAdmin && detail && <div className="road-card__subtitle">{label} · {detail.id}</div>}
        </div>
        <button type="button" className="sr-icon-btn road-card__close" onClick={onClose} aria-label="Bezárás">
          <X size={20} aria-hidden="true" />
        </button>
      </header>

      {loading ? (
        <div className="road-card__body sr-muted" role="status">Részletek betöltése…</div>
      ) : detail && (
        <div className="road-card__body">
          {imgUrl && imgUrl !== failedImage ? (
            <img className="road-card__image" src={imgUrl} alt="Utcaképfelvétel az útfelületről" onError={() => setFailedImage(imgUrl)} />
          ) : (
            <div className="sr-stat sr-muted">A felvétel nem érhető el.</div>
          )}
          <div className="road-card__row">
            <span className="sr-badge" style={{ backgroundColor: color, color: rqiTextColor(color) }}>
              {rqiScoreLabelHu(score)}
            </span>
            {score != null && <span className="road-card__dim">{formatScaleScore(score)}</span>}
          </div>
          {badProbability != null && (
            <div>
              <div className="road-card__row road-card__dim">
                <span>Rossz út valószínűsége</span>
                <strong className="road-card__strong">{formatPercent(badProbability)}</strong>
              </div>
              <div className="road-meter"><div style={{ width: `${badProbability * 100}%` }} /></div>
            </div>
          )}
          <div className="road-card__stats">
            <div className="sr-stat">
              <div className="sr-muted">Megbízhatóság:</div>{' '}
              <strong>ismeretlen</strong>
            </div>
            <div className="sr-stat" data-testid="capture-date">
              <div className="sr-muted">Felvétel ideje:</div>{' '}
              <strong>{formatCaptureDate(detail.capture_date)}</strong>
              {captureAge && <span> ({captureAge})</span>}
            </div>
          </div>
          {staleCapture ? (
            <p role="note" className="road-note">
              {STALE_AFTER_YEARS} évnél régebbi kép. Az út állapota azóta változhatott.
            </p>
          ) : (
            <p className="road-card__dim">A becslés a felvétel idején látható állapotot mutatja.</p>
          )}
          {detail.street_view_url && (
            <a className="sr-btn road-link" href={detail.street_view_url} target="_blank" rel="noopener noreferrer">
              <Camera size={18} aria-hidden="true" /> {CAPTURE_LINK_LABEL}
            </a>
          )}
          {isAdmin && (
            <>
              <div className="road-card__dim">
                Letöltve: {detail.created_at ? new Date(detail.created_at).toLocaleDateString('hu-HU') : 'ismeretlen'}
              </div>
              <button type="button" className="sr-btn sr-btn--block" onClick={() => onTrain(detail.id)}>
                Címkézés javítása
              </button>
            </>
          )}
        </div>
      )}
    </section>
  )
}
