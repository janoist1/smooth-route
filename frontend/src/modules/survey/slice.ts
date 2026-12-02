import { createSlice, type PayloadAction } from '@reduxjs/toolkit'
import { emptyStats, type RecorderUpdate, type SessionSummary, type SurveyState } from './types'

export const initialState: SurveyState = {
  status: 'idle', stats: emptyStats(), warnings: [], error: null,
  sessions: [], loading: false, busyId: null, download: null,
}

const slice = createSlice({
  name: 'survey', initialState,
  reducers: {
    enter(state) { state.loading = true },
    sessionsLoaded(state, action: PayloadAction<SessionSummary[]>) {
      state.sessions = action.payload
      state.loading = false
    },
    start(state) { state.status = 'starting'; state.error = null; state.stats = emptyStats(); state.warnings = [] },
    started(state) { if (state.status === 'starting') state.status = 'recording' },
    startFailed(state, action: PayloadAction<string>) {
      if (state.status !== 'starting') return
      state.status = 'error'
      state.error = action.payload
    },
    stop(state) { if (state.status === 'starting' || state.status === 'recording') state.status = 'stopping' },
    stopped(state) { state.status = state.error ? 'error' : 'idle' },
    updated(state, action: PayloadAction<RecorderUpdate>) {
      state.stats = action.payload.stats
      state.warnings = action.payload.warnings
      if (action.payload.error) {
        state.error = action.payload.error
        if (!action.payload.recording) state.status = 'error'
      } else if (!action.payload.recording && state.status === 'recording') {
        state.status = 'idle'
      }
    },
    exportSession(state, action: PayloadAction<string>) { state.busyId = action.payload; state.error = null },
    exportReady(state, action: PayloadAction<NonNullable<SurveyState['download']>>) {
      state.download = action.payload
      state.busyId = null
    },
    deleteSession(state, action: PayloadAction<string>) { state.busyId = action.payload; state.error = null },
    operationDone(state) { state.busyId = null },
    operationFailed(state, action: PayloadAction<string>) {
      state.error = action.payload
      state.busyId = null
      state.loading = false
    },
    clearDownload(state) { state.download = null },
  },
})

export const actions = slice.actions
export default slice.reducer
