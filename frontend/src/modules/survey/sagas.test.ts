import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSurveyRuntime } from './runtime'
import { actions } from './slice'
import { emptyStats } from './types'
import { surveyStorage } from './storage'
import { surveyRecorder } from './recorder'
import { surveyExporter } from './exporter'
import { memoryIndexedDB } from './testing/fakeIndexedDB'
import { makeSession } from './testing/fixtures'

vi.mock('./storage', async importOriginal => {
  const original = await importOriginal<typeof import('./storage')>()
  return { ...original, surveyStorage: new original.IndexedSurveyStorage() }
})
vi.mock('./recorder', () => ({ surveyRecorder: { activeId: undefined, ready: vi.fn(async () => {}), stop: vi.fn(async () => {}), snapshot: vi.fn() } }))
vi.mock('./exporter', () => ({ surveyExporter: { prepare: vi.fn(), dispose: vi.fn() } }))

const settle = async () => { for (let i = 0; i < 30; i++) await Promise.resolve() }
let runtime: ReturnType<typeof createSurveyRuntime>
const update = { stats: emptyStats(), warnings: [], error: null, recording: false }
beforeEach(() => {
  vi.useFakeTimers()
  const fake = memoryIndexedDB()
  vi.stubGlobal('indexedDB', fake.factory)
  vi.stubGlobal('IDBKeyRange', fake.keyRange)
  vi.clearAllMocks()
  vi.mocked(surveyRecorder.snapshot).mockReturnValue(update)
  runtime = createSurveyRuntime()
})
afterEach(() => {
  runtime.task.cancel()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('survey slice and saga flow', () => {
  it('recovers unfinished sessions as interrupted and still exports/deletes their chunks', async () => {
    // The adapter is module-scoped, like production; unique ids isolate tests.
    await surveyStorage.save(makeSession('recover'), { gps: [], motion: [], events: [] })
    runtime.store.dispatch(actions.enter())
    await settle()
    expect(runtime.store.getState().survey.sessions.find(s => s.header.id === 'recover')?.status).toBe('interrupted')
    expect((await surveyStorage.read('recover')).session.status).toBe('interrupted')
    vi.mocked(surveyExporter.prepare).mockResolvedValue({ url: 'blob:trip', filename: 'trip.json', shareable: true })
    runtime.store.dispatch(actions.exportSession('recover'))
    await settle()
    expect(surveyExporter.prepare).toHaveBeenCalledWith('recover')
    expect(runtime.store.getState().survey.download?.url).toBe('blob:trip')
    runtime.store.dispatch(actions.deleteSession('recover'))
    await settle()
    expect(runtime.store.getState().survey.sessions.some(s => s.header.id === 'recover')).toBe(false)
    expect(runtime.store.getState().survey.download).toBeNull()
    expect((await surveyStorage.list()).some(s => s.header.id === 'recover')).toBe(false)
  })

  it('transitions start/stop and feeds only live snapshots to Redux once per second', async () => {
    vi.mocked(surveyRecorder.snapshot).mockReturnValue({ ...update, recording: true, stats: { ...emptyStats(), motionSamples: 60, rateHz: 60 } })
    runtime.store.dispatch(actions.start())
    expect(runtime.store.getState().survey.status).toBe('starting')
    await settle()
    expect(runtime.store.getState().survey.status).toBe('recording')
    expect(runtime.store.getState().survey.stats.motionSamples).toBe(0)
    await vi.advanceTimersByTimeAsync(1000)
    expect(runtime.store.getState().survey.stats.motionSamples).toBe(60)
    expect(runtime.store.getState().survey).not.toHaveProperty('motion')
    vi.mocked(surveyRecorder.snapshot).mockReturnValue(update)
    runtime.store.dispatch(actions.stop())
    await settle()
    expect(surveyRecorder.stop).toHaveBeenCalled()
    expect(runtime.store.getState().survey.status).toBe('idle')
    runtime.task.cancel()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('handles start, export and delete failures without losing the session list', async () => {
    vi.mocked(surveyRecorder.ready).mockRejectedValueOnce(new Error('HTTPS szükséges'))
    runtime.store.dispatch(actions.start())
    await settle()
    expect(runtime.store.getState().survey).toMatchObject({ status: 'error', error: 'HTTPS szükséges' })
    vi.mocked(surveyExporter.prepare).mockRejectedValueOnce(new Error('full'))
    runtime.store.dispatch(actions.exportSession('missing'))
    await settle()
    expect(runtime.store.getState().survey.error).toMatch(/exportálás nem sikerült/)
    const spy = vi.spyOn(surveyStorage, 'remove').mockRejectedValueOnce(new Error('full'))
    runtime.store.dispatch(actions.deleteSession('missing'))
    await settle()
    expect(runtime.store.getState().survey.error).toMatch(/törlése nem sikerült/)
    expect(runtime.store.getState().survey.busyId).toBeNull()
    spy.mockRestore()
  })

  it('does not resurrect a recording when a pending start settles after stop', async () => {
    let resolve!: () => void
    vi.mocked(surveyRecorder.ready).mockImplementationOnce(() => new Promise(r => { resolve = r }))
    runtime.store.dispatch(actions.start())
    runtime.store.dispatch(actions.stop())
    await settle()
    vi.mocked(surveyRecorder.snapshot).mockReturnValue({ ...update, recording: true })
    resolve()
    await settle()
    expect(runtime.store.getState().survey.status).toBe('idle')
  })
})
