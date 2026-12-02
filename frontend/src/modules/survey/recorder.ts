import { ChunkBuffer, distanceMeters, estimateRate, finiteOrNull, relativeTime } from './encoding'
import { surveyStorage, type SurveyStorage } from './storage'
import { emptyStats, type RecorderUpdate, type SessionSummary, type StartOptions, type SurveyEvent } from './types'

const STORAGE_ERROR = 'A telefonra mentés nem sikerült. A rögzítés leállt. Szabadíts fel tárhelyet, és próbáld újra; a korábban mentett adatok exportálhatók.'
const SCREEN_WARNING = 'A képernyő ébren tartása nem érhető el. Tartsd bekapcsolva a képernyőt, és ne válts másik alkalmazásra.'
type MotionConstructor = typeof DeviceMotionEvent & { requestPermission?: () => Promise<string> }

function requestMotionPermission(Motion: MotionConstructor): Promise<void> {
  const failed = () => new Error('A mozgásérzékelő engedélyezése nem sikerült. Engedélyezd a mozgás és tájolás elérését a Safariban.')
  try {
    return Motion.requestPermission
      ? Motion.requestPermission().then(result => {
        if (result !== 'granted') throw new Error('A mozgásérzékelő engedélye megtagadva. Engedélyezd a mozgás és tájolás elérését a Safari webhelybeállításaiban.')
      }, () => { throw failed() })
      : Promise.resolve()
  } catch { return Promise.reject(failed()) }
}

/** Owns all high-frequency data. Redux sees only snapshot(), never sample arrays. */
export class SurveyRecorder {
  private buffer = new ChunkBuffer()
  private session: SessionSummary | null = null
  private active = false
  private startTask: Promise<void> = Promise.resolve()
  private abortStart?: () => void
  private creation: Promise<void> = Promise.resolve()
  private stopTask?: Promise<void>
  private writeTask?: Promise<void>
  private timer?: ReturnType<typeof setInterval>
  private watchId?: number
  private lock?: WakeLockSentinel
  private lockPending = false
  private generation = 0
  private chunkIndex = 0
  private startPerformance = 0
  private stats = emptyStats()
  private timestamps: number[] = []
  private firstMotion: number | null = null
  private lastMotion = 0
  private lastGpsTime = -Infinity
  private lastGps: GeolocationCoordinates | null = null
  private gpsGap = false
  private hidden = false
  private warnings = new Set<string>()
  private gpsWarning: string | null = null
  private error: string | null = null

  private readonly storage: SurveyStorage
  constructor(storage: SurveyStorage = surveyStorage) { this.storage = storage }

  get activeId() { return this.active || this.stopTask ? this.session?.header.id : undefined }

  /** Called directly by the click handler, before any await or Redux dispatch. */
  begin(options: StartOptions): boolean {
    if (this.active || this.stopTask) return false
    this.error = null
    this.warnings.clear()
    this.stats = emptyStats()
    this.buffer = new ChunkBuffer()
    this.timestamps = []
    this.firstMotion = null
    this.lastMotion = 0
    this.lastGpsTime = -Infinity
    this.lastGps = null
    this.gpsGap = false
    this.gpsWarning = null
    this.hidden = false
    this.chunkIndex = 0
    this.session = null
    this.creation = Promise.resolve()
    this.generation++
    this.lockPending = false
    this.startTask = this.start(options, this.generation)
    // The saga attaches its rejection handler immediately after begin returns.
    void this.startTask.catch(() => {})
    return true
  }

  ready = () => this.startTask

  private async start(options: StartOptions, generation: number): Promise<void> {
    try {
      if (!window.isSecureContext) throw new Error('Az iPhone érzékelőihez HTTPS-kapcsolat szükséges. Nyisd meg az oldalt HTTPS-címen; a helyi HTTP-cím nem elég.')
      const Motion = window.DeviceMotionEvent as MotionConstructor | undefined
      if (!Motion) throw new Error('Ez a böngésző nem támogatja a mozgásérzékelőt. Próbáld meg az iPhone Safarijában.')
      if (!navigator.geolocation) throw new Error('Ez a böngésző nem támogatja a helymeghatározást.')

      const epoch = Date.now()
      this.startPerformance = performance.now()
      this.session = {
        header: {
          id: crypto.randomUUID(), startTime: new Date(epoch).toISOString(), startEpochMs: epoch,
          userAgent: navigator.userAgent,
          platform: { platform: navigator.platform, language: navigator.language, maxTouchPoints: navigator.maxTouchPoints },
          screenOrientation: { type: screen.orientation?.type ?? null, angle: screen.orientation?.angle ?? null },
          measuredRateHz: 0, appVersion: import.meta.env.VITE_APP_VERSION ?? 'development',
          mount: options.mount.trim(), vehicle: options.vehicle.trim(),
        },
        status: 'recording', durationMs: 0, bytes: 0,
      }
      this.active = true
      const aborted = new Promise<never>((_, reject) => {
        this.abortStart = () => reject(new Error('A rögzítés indítása megszakadt.'))
      })
      void aborted.catch(() => {})

      // These three permission-sensitive APIs all run in the original tap stack.
      const permission = requestMotionPermission(Motion)
      void permission.catch(() => {})
      window.addEventListener('devicemotion', this.onMotion)
      document.addEventListener('visibilitychange', this.onVisibility)
      window.addEventListener('pagehide', this.onPageHide)
      try {
        this.watchId = navigator.geolocation.watchPosition(position => {
          if (generation === this.generation) this.onGps(position)
        }, error => {
          if (generation === this.generation) this.onGpsError(error)
        }, {
          enableHighAccuracy: true, maximumAge: 0, timeout: 15000,
        })
      } catch {
        throw new Error('A helymeghatározás indítása nem sikerült. Engedélyezd a helyzet elérését a Safari webhelybeállításaiban.')
      }
      this.requestWakeLock()
      this.creation = this.storage.save(this.session)
      // Persist even during the first GPS/permission prompt.
      this.timer = setInterval(() => { void this.flush().catch(() => this.fail(STORAGE_ERROR)) }, 2000)
      await Promise.race([Promise.all([permission, this.creation]), aborted])
      if (!this.active) throw new Error('A rögzítés indítása megszakadt.')
    } catch (error) {
      if (this.active && generation === this.generation) {
        this.error = error instanceof Error && /^(A mozgás|A helymeghatározás)/.test(error.message) ? error.message : STORAGE_ERROR
        await this.stop('interrupted').catch(() => {})
      }
      throw error
    }
  }

  private elapsed() { return Math.max(0, performance.now() - this.startPerformance) }

  snapshot = (): RecorderUpdate => {
    const now = this.active ? this.elapsed() : this.stats.elapsedMs
    this.timestamps = this.timestamps.filter(t => t >= now - 5000)
    const warnings = [...this.warnings]
    if (this.gpsWarning) warnings.push(this.gpsWarning)
    if (this.active && now > 5000 && now - this.lastGpsTime > 5000) warnings.push('Nincs friss GPS-helyzet. Várj jobb vételre.')
    if (this.active && now > 5000 && (!this.stats.motionSamples || now - this.lastMotion > 5000)) warnings.push('Nem érkezik mozgásadat. Ellenőrizd az engedélyt, és tartsd elöl ezt az oldalt.')
    return {
      stats: { ...this.stats, elapsedMs: now, rateHz: estimateRate(this.timestamps, now) },
      warnings, error: this.error, recording: this.active,
    }
  }

  private onMotion = (event: DeviceMotionEvent) => {
    if (!this.active || !this.session) return
    const t = relativeTime(event.timeStamp, this.session.header.startEpochMs, this.startPerformance)
    const a = event.accelerationIncludingGravity
    const r = event.rotationRate
    this.buffer.motion([t, finiteOrNull(a?.x), finiteOrNull(a?.y), finiteOrNull(a?.z), finiteOrNull(r?.alpha), finiteOrNull(r?.beta), finiteOrNull(r?.gamma), event.interval])
    this.stats.motionSamples++
    this.firstMotion ??= t
    this.lastMotion = t
    this.timestamps.push(t)
    // A sliding window also bounds memory if the UI is unmounted or throttled.
    this.timestamps = this.timestamps.filter(timestamp => timestamp >= t - 5000)
    this.checkCapacity()
  }

  private onGps = (position: GeolocationPosition) => {
    if (!this.active || !this.session) return
    const t = Math.max(0, position.timestamp - this.session.header.startEpochMs)
    const c = position.coords
    if (this.gpsGap) {
      this.buffer.event({ t, type: 'resume', reason: 'gps-fix' })
      this.gpsGap = false
    }
    this.gpsWarning = null
    // watchPosition has no frequency option. Retain at most one fix per second.
    if (t - this.lastGpsTime < 1000) return
    this.buffer.gps([t, c.latitude, c.longitude, c.accuracy, finiteOrNull(c.speed), finiteOrNull(c.heading), finiteOrNull(c.altitude)])
    if (this.lastGps) this.stats.distanceM += distanceMeters(this.lastGps, c)
    this.lastGps = c
    this.lastGpsTime = t
    this.stats.accuracy = c.accuracy
    this.stats.speed = finiteOrNull(c.speed)
    this.stats.course = finiteOrNull(c.heading)
    this.checkCapacity()
  }

  private onGpsError = (error: GeolocationPositionError) => {
    if (!this.active) return
    this.gap('gps-error', error.code)
    this.gpsGap = true
    this.lastGps = null
    this.stats.accuracy = this.stats.speed = this.stats.course = null
    this.gpsWarning = error.code === 1
      ? 'A helymeghatározás engedélye megtagadva. Engedélyezd a helyzet elérését a Safari webhelybeállításaiban.'
      : error.code === 3 ? 'A GPS-helyzet lekérése túllépte az időkeretet. Várj jobb vételre.' : 'A GPS-helyzet nem érhető el. Várj jobb vételre.'
    if (error.code === 1) this.fail(this.gpsWarning)
  }

  private gap(reason: SurveyEvent['reason'], code?: number) {
    this.buffer.event({ t: this.elapsed(), type: 'gap', reason, ...(code == null ? {} : { code }) })
    this.stats.gaps++
  }

  private onVisibility = () => {
    if (!this.active) return
    if (document.visibilityState === 'hidden' && !this.hidden) {
      this.hidden = true
      this.gap('hidden')
      this.lastGps = null
      if (this.lock) { void this.lock.release().catch(() => {}); this.lock = undefined }
      this.warnings.add('Az oldal háttérbe került; az iPhone ilyenkor szünetelteti az érzékelőket. Az adatszünetet megjelöltük.')
      void this.checkpoint().catch(() => this.fail(STORAGE_ERROR))
    } else if (document.visibilityState === 'visible') {
      if (this.hidden) {
        this.hidden = false
        this.buffer.event({ t: this.elapsed(), type: 'resume', reason: 'visible' })
      }
      this.requestWakeLock()
    }
  }

  private onPageHide = () => { void this.stop('interrupted').catch(() => {}) }

  private requestWakeLock() {
    if (!navigator.wakeLock?.request) { this.warnings.add(SCREEN_WARNING); return }
    if (this.lockPending || this.lock || document.visibilityState === 'hidden') return
    this.lockPending = true
    const generation = this.generation
    let request: Promise<WakeLockSentinel>
    try { request = navigator.wakeLock.request('screen') } catch {
      this.lockPending = false
      this.warnings.add(SCREEN_WARNING)
      return
    }
    void request.then(lock => {
      if (!this.active || generation !== this.generation || document.visibilityState === 'hidden') {
        void lock.release().catch(() => {})
        return
      }
      this.lock = lock
      this.warnings.delete(SCREEN_WARNING)
      lock.addEventListener('release', () => {
        if (this.lock === lock) this.lock = undefined
        if (this.active && generation === this.generation) this.warnings.add(SCREEN_WARNING)
      })
    }, () => { if (this.active && generation === this.generation) this.warnings.add(SCREEN_WARNING) })
      .finally(() => { if (generation === this.generation) this.lockPending = false })
  }

  private checkCapacity() {
    // Stop rather than growing an unbounded queue on a stalled/full database.
    if (this.buffer.length > 10000) this.fail(STORAGE_ERROR)
  }

  private fail(message: string) {
    this.error = message
    if (this.active && message === STORAGE_ERROR) this.gap('storage-error')
    void this.stop('interrupted').catch(() => {})
  }

  private async checkpoint() {
    // A visibility gap can arrive while the preceding window is still writing.
    await this.writeTask
    await this.flush()
  }

  flush = (): Promise<void> => {
    if (this.writeTask) return this.writeTask
    this.writeTask = this.write().finally(() => { this.writeTask = undefined })
    return this.writeTask
  }

  private async write() {
    await this.creation
    if (!this.session) return
    const chunk = this.buffer.drain()
    const durationMs = this.active ? this.elapsed() : this.stats.elapsedMs
    const measuredRateHz = this.firstMotion != null && this.lastMotion > this.firstMotion
      ? (this.stats.motionSamples - 1) * 1000 / (this.lastMotion - this.firstMotion) : 0
    const bytes = new Blob([JSON.stringify(chunk)]).size
    const session = { ...this.session, header: { ...this.session.header, measuredRateHz }, durationMs, bytes: this.session.bytes + bytes }
    try {
      await this.storage.save(session, chunk, this.chunkIndex)
      this.session = session
      this.chunkIndex++
    } catch (error) {
      this.buffer.restore(chunk)
      throw error
    }
  }

  stop = (status: 'completed' | 'interrupted' = 'completed'): Promise<void> => {
    if (this.stopTask) return this.stopTask
    if (!this.active) return Promise.resolve()
    this.stats.elapsedMs = this.elapsed()
    this.buffer.event({ t: this.stats.elapsedMs, type: 'stop' })
    this.active = false
    this.abortStart?.()
    window.removeEventListener('devicemotion', this.onMotion)
    document.removeEventListener('visibilitychange', this.onVisibility)
    window.removeEventListener('pagehide', this.onPageHide)
    if (this.watchId != null) navigator.geolocation.clearWatch(this.watchId)
    this.watchId = undefined
    clearInterval(this.timer)
    if (this.lock) { void this.lock.release().catch(() => {}); this.lock = undefined }
    this.stopTask = (async () => {
      try {
        await this.writeTask?.catch(() => {})
        await this.flush()
        if (this.session) {
          this.session = { ...this.session, status }
          await this.storage.save(this.session)
        }
      } catch {
        this.error = STORAGE_ERROR
        throw new Error(STORAGE_ERROR)
      }
    })().finally(() => { this.stopTask = undefined })
    return this.stopTask
  }
}

export const surveyRecorder = new SurveyRecorder()
