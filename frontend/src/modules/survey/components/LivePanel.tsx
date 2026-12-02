import type { LiveStats } from '../types'
import { duration } from '../formatting'

export function LivePanel({ stats }: { stats: LiveStats }) {
  const number = (value: number | null, digits = 0) => value == null ? '—' : value.toLocaleString('hu-HU', { maximumFractionDigits: digits })
  return (
    <dl className="survey-metrics" aria-label="Élő mérési adatok">
      <div><dt>Eltelt idő</dt><dd>{duration(stats.elapsedMs)}</dd></div>
      <div><dt>Mozgásmérés</dt><dd>{number(stats.rateHz, 1)} <small>Hz</small></dd></div>
      <div><dt>GPS-pontosság</dt><dd>{number(stats.accuracy)} <small>m</small></dd></div>
      <div><dt>Sebesség</dt><dd>{number(stats.speed == null ? null : stats.speed * 3.6)} <small>km/h</small></dd></div>
      <div><dt>Haladási irány</dt><dd>{number(stats.course)}<small>°</small></dd></div>
      <div><dt>Mozgásminták</dt><dd>{number(stats.motionSamples)}</dd></div>
      <div><dt>Megtett út</dt><dd>{number(stats.distanceM / 1000, 2)} <small>km</small></dd></div>
      <div><dt>Adatszünetek</dt><dd>{stats.gaps}</dd></div>
    </dl>
  )
}
