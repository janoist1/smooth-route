import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SurveyRecorder } from './recorder'
import { IndexedSurveyStorage } from './storage'
import { memoryIndexedDB } from './testing/fakeIndexedDB'
import { gpsPosition, motionEvent } from './testing/fixtures'

let success: PositionCallback
let failure: PositionErrorCallback
let storage: IndexedSurveyStorage
let recorder: SurveyRecorder
let fake: ReturnType<typeof memoryIndexedDB>
const permission = vi.fn<() => Promise<string>>()
const watch = vi.fn()
const clear = vi.fn()
const wake = vi.fn()
let visibility: ReturnType<typeof vi.spyOn>

function wakeLock() {
  const lock = new EventTarget()
  return Object.assign(lock, { release: vi.fn(async () => { lock.dispatchEvent(new Event('release')) }) })
}

const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve() }

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-02T09:00:00Z'))
  fake = memoryIndexedDB()
  vi.stubGlobal('indexedDB', fake.factory)
  vi.stubGlobal('IDBKeyRange', fake.keyRange)
  vi.stubGlobal('isSecureContext', true)
  class Motion extends Event { static requestPermission = permission }
  vi.stubGlobal('DeviceMotionEvent', Motion)
  permission.mockReset().mockResolvedValue('granted')
  watch.mockReset().mockImplementation((s: PositionCallback, f: PositionErrorCallback) => { success = s; failure = f; return 7 })
  clear.mockReset()
  wake.mockReset().mockImplementation(async () => wakeLock())
  vi.stubGlobal('navigator', { geolocation: { watchPosition: watch, clearWatch: clear }, wakeLock: { request: wake }, userAgent: 'iPhone Safari', platform: 'iPhone', language: 'hu-HU', maxTouchPoints: 5 })
  visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  storage = new IndexedSurveyStorage()
  recorder = new SurveyRecorder(storage)
})

afterEach(async () => {
  await recorder.stop().catch(() => {})
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('phone recorder lifecycle', () => {
  it('requests all three APIs synchronously in the tap stack and persists native events in chunks', async () => {
    expect(recorder.begin({ mount: ' windscreen ', vehicle: 'car' })).toBe(true)
    expect(permission).toHaveBeenCalledOnce()
    expect(watch).toHaveBeenCalledWith(expect.any(Function), expect.any(Function), { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 })
    expect(wake).toHaveBeenCalledWith('screen')
    expect(recorder.begin({ mount: '', vehicle: '' })).toBe(false)
    await recorder.ready()
    success(gpsPosition())
    for (let i = 0; i < 121; i++) {
      window.dispatchEvent(motionEvent())
      await vi.advanceTimersByTimeAsync(1000 / 60)
    }
    success(gpsPosition(47.501))
    expect(recorder.snapshot().stats).toMatchObject({ motionSamples: 121, accuracy: 6, speed: 10, course: 90 })
    expect(recorder.snapshot().stats.rateHz).toBeCloseTo(60, 0)
    expect(recorder.snapshot().stats.distanceM).toBeCloseTo(111.195, 2)
    const checkpoints = await storage.list()
    expect(checkpoints[0].status).toBe('recording')
    expect((await storage.read(checkpoints[0].header.id)).chunks.length).toBeGreaterThan(0)
    await recorder.stop()
    const { session, chunks } = await storage.read(checkpoints[0].header.id)
    expect(session.status).toBe('completed')
    expect(session.header.mount).toBe('windscreen')
    expect(session.header.measuredRateHz).toBeCloseTo(60, 0)
    expect(chunks.flatMap(c => c.motion)).toHaveLength(121)
    expect(chunks[0].motion[0].slice(1)).toEqual([0, 1.25, 9.81, 0, null, -1, 1000 / 60])
    expect(chunks.flatMap(c => c.gps)).toHaveLength(2)
    expect(clear).toHaveBeenCalledWith(7)
    window.dispatchEvent(motionEvent())
    expect(recorder.snapshot().stats.motionSamples).toBe(121)
  })

  it('marks hidden/GPS gaps and resumes, reacquires wake lock, and avoids joining distance across gaps', async () => {
    recorder.begin({ mount: '', vehicle: '' })
    await recorder.ready()
    success(gpsPosition())
    await vi.advanceTimersByTimeAsync(1000)
    visibility.mockReturnValue('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    document.dispatchEvent(new Event('visibilitychange'))
    await settle()
    visibility.mockReturnValue('visible')
    document.dispatchEvent(new Event('visibilitychange'))
    await settle()
    expect(wake).toHaveBeenCalledTimes(2)
    failure({ code: 2, message: 'unavailable' } as GeolocationPositionError)
    await vi.advanceTimersByTimeAsync(1000)
    success(gpsPosition(48))
    expect(recorder.snapshot().stats.distanceM).toBe(0)
    expect(recorder.snapshot().stats.gaps).toBe(2)
    await recorder.stop()
    const [session] = await storage.list()
    const events = (await storage.read(session.header.id)).chunks.flatMap(c => c.events)
    expect(events.map(e => [e.type, e.reason])).toEqual([
      ['gap', 'hidden'], ['resume', 'visible'], ['gap', 'gps-error'], ['resume', 'gps-fix'], ['stop', undefined],
    ])
    expect(events[0].t).toBeCloseTo(1000)
    expect(events[2].code).toBe(2)
  })

  it('rejects insecure context without requesting sensors', async () => {
    vi.stubGlobal('isSecureContext', false)
    recorder.begin({ mount: '', vehicle: '' })
    await expect(recorder.ready()).rejects.toThrow('HTTPS')
    expect(permission).not.toHaveBeenCalled()
    expect(watch).not.toHaveBeenCalled()
  })

  it('cleans up denied motion or location permission with Hungarian errors', async () => {
    permission.mockResolvedValue('denied')
    recorder.begin({ mount: '', vehicle: '' })
    await expect(recorder.ready()).rejects.toThrow('mozgásérzékelő engedélye megtagadva')
    expect(clear).toHaveBeenCalled()
    permission.mockResolvedValue('granted')
    recorder.begin({ mount: '', vehicle: '' })
    await recorder.ready()
    failure({ code: 1 } as GeolocationPositionError)
    await settle()
    expect(recorder.snapshot()).toMatchObject({ recording: false, error: expect.stringContaining('helymeghatározás engedélye megtagadva') })
  })

  it('warns when wake lock is unavailable and when streams go silent', async () => {
    vi.stubGlobal('navigator', { ...navigator, wakeLock: undefined })
    recorder.begin({ mount: '', vehicle: '' })
    await recorder.ready()
    await vi.advanceTimersByTimeAsync(6000)
    expect(recorder.snapshot().warnings.join(' ')).toMatch(/Tartsd bekapcsolva.*Nincs friss GPS.*Nem érkezik mozgásadat/)
  })

  it('stops and bounds memory on failed storage, retaining the last durable chunk', async () => {
    recorder.begin({ mount: '', vehicle: '' })
    await recorder.ready()
    window.dispatchEvent(motionEvent())
    await recorder.flush()
    window.dispatchEvent(motionEvent())
    fake.failNextTransaction()
    await vi.advanceTimersByTimeAsync(2000)
    await settle()
    expect(recorder.snapshot().recording).toBe(false)
    expect(recorder.snapshot().error).toMatch(/mentés nem sikerült/)
    const [session] = await storage.list()
    expect(session.status).toBe('interrupted')
    expect((await storage.read(session.header.id)).chunks.flatMap(c => c.motion)).toHaveLength(2)
  })

  it('releases a late wake lock and settles an in-flight permission on stop', async () => {
    let grant!: (lock: ReturnType<typeof wakeLock>) => void
    wake.mockImplementation(() => new Promise(resolve => { grant = resolve }))
    permission.mockImplementation(() => new Promise(() => {}))
    recorder.begin({ mount: '', vehicle: '' })
    await recorder.stop()
    await expect(recorder.ready()).rejects.toThrow('megszakadt')
    const lock = wakeLock()
    grant(lock)
    await settle()
    expect(lock.release).toHaveBeenCalledOnce()
    expect(recorder.snapshot().recording).toBe(false)
  })

  it('flushes a hidden gap even when the previous chunk is still writing', async () => {
    recorder.begin({ mount: '', vehicle: '' })
    await recorder.ready()
    let finish!: () => void
    const saved = storage.save.bind(storage)
    vi.spyOn(storage, 'save').mockImplementationOnce(async (...args) => {
      await new Promise<void>(resolve => { finish = resolve })
      await saved(...args)
    })
    window.dispatchEvent(motionEvent())
    const writing = recorder.flush()
    await settle()
    visibility.mockReturnValue('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    finish()
    await writing
    await settle()
    const [session] = await storage.list()
    const events = (await storage.read(session.header.id)).chunks.flatMap(c => c.events)
    expect(events).toContainEqual({ t: 0, type: 'gap', reason: 'hidden' })
  })

  it('stops collecting at the buffer limit when a database write stalls', async () => {
    recorder.begin({ mount: '', vehicle: '' })
    await recorder.ready()
    let finish!: () => void
    const saved = storage.save.bind(storage)
    vi.spyOn(storage, 'save').mockImplementationOnce(async (...args) => {
      await new Promise<void>(resolve => { finish = resolve })
      await saved(...args)
    })
    window.dispatchEvent(motionEvent())
    const writing = recorder.flush()
    await settle()
    let now = 0
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    for (let i = 0; i < 11000; i++) {
      now += 16.67
      window.dispatchEvent(motionEvent(now))
    }
    expect(recorder.snapshot().recording).toBe(false)
    expect(recorder.snapshot().stats.motionSamples).toBeLessThan(11000)
    expect(clear).toHaveBeenCalled()
    finish()
    await writing
    await recorder.stop()
    const [session] = await storage.list()
    expect(session.status).toBe('interrupted')
  })

  it('reports synchronous permission failures and treats rejected wake lock as a warning', async () => {
    permission.mockImplementationOnce(() => { throw new DOMException('Denied', 'NotAllowedError') })
    recorder.begin({ mount: '', vehicle: '' })
    await expect(recorder.ready()).rejects.toThrow('mozgásérzékelő engedélyezése nem sikerült')
    wake.mockRejectedValueOnce(new DOMException('Denied', 'NotAllowedError'))
    recorder.begin({ mount: '', vehicle: '' })
    await recorder.ready()
    expect(recorder.snapshot().recording).toBe(true)
    expect(recorder.snapshot().warnings.join(' ')).toMatch(/Tartsd bekapcsolva/)
  })
})
