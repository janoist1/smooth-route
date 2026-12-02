export type GpsRow = [number, number, number, number, number | null, number | null, number | null]
export type MotionRow = [number, number | null, number | null, number | null, number | null, number | null, number | null, number]

export interface SurveyEvent {
  t: number
  type: 'gap' | 'resume' | 'stop'
  reason?: 'hidden' | 'gps-error' | 'visible' | 'gps-fix' | 'storage-error'
  code?: number
}

export interface SurveyHeader {
  id: string
  startTime: string
  startEpochMs: number
  userAgent: string
  platform: { platform: string; language: string; maxTouchPoints: number }
  screenOrientation: { type: string | null; angle: number | null }
  measuredRateHz: number
  appVersion: string
  mount: string
  vehicle: string
}

export interface SurveyChunk {
  gps: GpsRow[]
  motion: MotionRow[]
  events: SurveyEvent[]
}

export interface SessionSummary {
  header: SurveyHeader
  status: 'recording' | 'completed' | 'interrupted'
  durationMs: number
  bytes: number
}

export interface LiveStats {
  elapsedMs: number
  rateHz: number
  accuracy: number | null
  speed: number | null
  course: number | null
  motionSamples: number
  distanceM: number
  gaps: number
}

export const emptyStats = (): LiveStats => ({
  elapsedMs: 0, rateHz: 0, accuracy: null, speed: null, course: null,
  motionSamples: 0, distanceM: 0, gaps: 0,
})

export interface RecorderUpdate {
  stats: LiveStats
  warnings: string[]
  error: string | null
  recording: boolean
}

export interface SurveyState {
  status: 'idle' | 'starting' | 'recording' | 'stopping' | 'error'
  stats: LiveStats
  warnings: string[]
  error: string | null
  sessions: SessionSummary[]
  loading: boolean
  busyId: string | null
  download: { url: string; filename: string; shareable: boolean } | null
}

export interface StartOptions { mount: string; vehicle: string }
