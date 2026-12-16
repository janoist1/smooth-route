import { RQI_UNKNOWN } from '../../ui'
import { formatKm, formatPercent } from '../segments/labels'
import type { RouteSummary } from '../segments/routeSummary'

export default function RouteQualityBar({ summary, decorative = false }: { summary: RouteSummary; decorative?: boolean }) {
  const parts = summary.classes.filter(level => level.share > 0)
  const labels = parts.map(level => `${level.label}: ${formatKm(level.lengthM)}`)
  if (summary.unknownShare > 0) labels.push(`${RQI_UNKNOWN.label_hu}: ${formatPercent(summary.unknownShare)}`)

  return (
    <span
      className="route-quality__bar"
      aria-hidden={decorative || undefined}
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : labels.join(', ') || RQI_UNKNOWN.label_hu}
      style={{ backgroundColor: RQI_UNKNOWN.color }}
    >
      {parts.map(level => (
        <span
          key={level.rqi}
          data-testid={decorative ? undefined : `route-bar-${level.key}`}
          title={`${level.label}: ${formatKm(level.lengthM)}`}
          style={{ width: `${(level.share * 100).toFixed(2)}%`, backgroundColor: level.color }}
        />
      ))}
    </span>
  )
}
