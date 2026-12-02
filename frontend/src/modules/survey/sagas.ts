import { eventChannel, type EventChannel, type SagaIterator } from 'redux-saga'
import { call, fork, put, take } from 'redux-saga/effects'
import { surveyRecorder } from './recorder'
import { surveyExporter } from './exporter'
import { surveyStorage } from './storage'
import { actions } from './slice'
import type { RecorderUpdate, SessionSummary, SurveyState } from './types'

export function* loadSessions(): SagaIterator {
  try {
    const sessions: SessionSummary[] = yield call([surveyStorage, surveyStorage.list])
    // A persisted recording belongs to this process only if its recorder is live.
    for (const session of sessions) {
      if (session.status === 'recording' && session.header.id !== surveyRecorder.activeId) {
        session.status = 'interrupted'
        yield call([surveyStorage, surveyStorage.save], session)
      }
    }
    yield put(actions.sessionsLoaded(sessions))
  } catch {
    yield put(actions.operationFailed('A mentett felmérések nem olvashatók. Ellenőrizd a böngésző tárhelyét; ne használj privát böngészést.'))
  }
}

export function* startRecording(): SagaIterator {
  try {
    yield call(surveyRecorder.ready)
    if (surveyRecorder.snapshot().recording) yield put(actions.started())
  } catch (error) {
    const message = surveyRecorder.snapshot().error ?? (error instanceof Error && /HTTPS|mozgás|böngésző|helymeghatározás/.test(error.message)
      ? error.message : 'A rögzítés indítása nem sikerült. Ellenőrizd az engedélyeket és a telefon szabad tárhelyét.')
    yield put(actions.startFailed(message))
  }
}

export function* stopRecording(): SagaIterator {
  try {
    yield call(surveyRecorder.stop)
    yield put(actions.updated(surveyRecorder.snapshot()))
    yield put(actions.stopped())
    yield call(loadSessions)
  } catch {
    yield put(actions.operationFailed('A mentés nem sikerült. A korábban mentett adatok exportálhatók; ellenőrizd a telefon szabad tárhelyét.'))
    yield put(actions.stopped())
  }
}

/** One small Redux update per second, independently of native sensor frequency. */
export function* watchRecorder(): SagaIterator {
  const channel: EventChannel<RecorderUpdate> = eventChannel(emit => {
    const timer = setInterval(() => emit(surveyRecorder.snapshot()), 1000)
    return () => clearInterval(timer)
  })
  let wasRecording = false
  let lastError: string | null = null
  let lastElapsed = 0
  try {
    while (true) {
      const update: RecorderUpdate = yield take(channel)
      yield put(actions.updated(update))
      const stoppedBetweenTicks = update.stats.elapsedMs > 0 && update.stats.elapsedMs !== lastElapsed
      if (!update.recording && (wasRecording || stoppedBetweenTicks || update.error !== lastError && update.error)) yield call(loadSessions)
      wasRecording = update.recording
      lastError = update.error
      lastElapsed = update.stats.elapsedMs
    }
  } finally { channel.close() }
}

export function* exportSession(action: ReturnType<typeof actions.exportSession>): SagaIterator {
  try {
    const result: NonNullable<SurveyState['download']> = yield call(surveyExporter.prepare, action.payload)
    yield put(actions.exportReady(result))
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      yield put(actions.operationDone())
      return
    }
    yield put(actions.operationFailed('Az exportálás nem sikerült. Próbáld újra; a mentett felmérés megmaradt.'))
  }
}

export function* deleteSession(action: ReturnType<typeof actions.deleteSession>): SagaIterator {
  try {
    if (action.payload === surveyRecorder.activeId) throw new Error('active')
    yield call([surveyStorage, surveyStorage.remove], action.payload)
    surveyExporter.dispose()
    yield put(actions.clearDownload())
    yield put(actions.operationDone())
    yield call(loadSessions)
  } catch {
    yield put(actions.operationFailed('A felmérés törlése nem sikerült. Rögzítés közben nem törölhető az aktuális út.'))
  }
}

/** Serial command handlers ignore duplicate taps while their operation runs.
 * Keeping this small watcher here avoids adding saga helpers to the map vendor. */
function watchCommand<A>(pattern: string, worker: (action: A) => SagaIterator) {
  return function* (): SagaIterator {
    while (true) {
      const action: A = yield take(pattern)
      yield call(worker, action)
    }
  }
}

export default [
  fork(watchRecorder),
  fork(watchCommand(actions.enter.type, loadSessions)),
  fork(watchCommand(actions.start.type, startRecording)),
  fork(watchCommand(actions.stop.type, stopRecording)),
  fork(watchCommand(actions.exportSession.type, exportSession)),
  fork(watchCommand(actions.deleteSession.type, deleteSession)),
]
