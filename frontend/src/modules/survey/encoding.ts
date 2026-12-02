import type { GpsRow, MotionRow, SessionSummary, SurveyChunk } from './types'

export const GPS_COLUMNS = ['t_ms', 'latitude', 'longitude', 'accuracy_m', 'speed_m_s', 'course_deg', 'altitude_m'] as const
export const MOTION_COLUMNS = ['t_ms', 'accel_gravity_x_m_s2', 'accel_gravity_y_m_s2', 'accel_gravity_z_m_s2', 'rotation_alpha_deg_s', 'rotation_beta_deg_s', 'rotation_gamma_deg_s', 'interval_ms'] as const

export const finiteOrNull = (value: number | null | undefined): number | null =>
  value != null && Number.isFinite(value) ? value : null

/** Old WebKit uses epoch event timestamps; modern browsers use the time origin. */
export function relativeTime(timestamp: number, startEpoch: number, startPerformance: number): number {
  return Math.max(0, Math.round((timestamp > 1e12 ? timestamp - startEpoch : timestamp - startPerformance) * 1000) / 1000)
}

export function estimateRate(timestamps: readonly number[], now: number, windowMs = 5000): number {
  const recent = timestamps.filter(t => t >= now - windowMs && t <= now)
  if (recent.length < 2) return 0
  const span = recent[recent.length - 1] - recent[0]
  return span > 0 ? (recent.length - 1) * 1000 / span : 0
}

/** Great-circle distance, without processing or filtering the raw GPS rows. */
export function distanceMeters(a: Pick<GeolocationCoordinates, 'latitude' | 'longitude'>, b: Pick<GeolocationCoordinates, 'latitude' | 'longitude'>): number {
  const rad = Math.PI / 180
  const dLat = (b.latitude - a.latitude) * rad
  const dLon = (b.longitude - a.longitude) * rad
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLon / 2) ** 2
  return 6371000 * 2 * Math.asin(Math.sqrt(Math.min(1, h)))
}

export function encodeSession(session: SessionSummary, chunks: SurveyChunk[]) {
  const gps: GpsRow[] = []
  const motion: MotionRow[] = []
  const events: SurveyChunk['events'] = []
  for (const chunk of chunks) {
    gps.push(...chunk.gps)
    motion.push(...chunk.motion)
    events.push(...chunk.events)
  }
  return {
    format: 'simaut-phone-survey', version: 1,
    header: { ...session.header, status: session.status, durationMs: session.durationMs },
    gps: { columns: GPS_COLUMNS, rows: gps },
    motion: { columns: MOTION_COLUMNS, rows: motion },
    events,
  }
}

/** Only the current write window is retained; persisted arrays are released. */
export class ChunkBuffer {
  private chunk: SurveyChunk = { gps: [], motion: [], events: [] }
  get length() { return this.chunk.gps.length + this.chunk.motion.length + this.chunk.events.length }
  gps(row: GpsRow) { this.chunk.gps.push(row) }
  motion(row: MotionRow) { this.chunk.motion.push(row) }
  event(event: SurveyChunk['events'][number]) { this.chunk.events.push(event) }
  drain(): SurveyChunk {
    const chunk = this.chunk
    this.chunk = { gps: [], motion: [], events: [] }
    return chunk
  }
  restore(chunk: SurveyChunk) {
    this.chunk = {
      gps: [...chunk.gps, ...this.chunk.gps],
      motion: [...chunk.motion, ...this.chunk.motion],
      events: [...chunk.events, ...this.chunk.events],
    }
  }
}
