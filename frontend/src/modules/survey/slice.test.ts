import { describe, expect, it } from 'vitest'
import reducer, { actions, initialState } from './slice'
import { emptyStats } from './types'

describe('survey state transitions', () => {
  it('ignores a stale start success or failure after the user stops', () => {
    const starting = reducer(initialState, actions.start())
    const stopping = reducer(starting, actions.stop())
    expect(reducer(stopping, actions.started()).status).toBe('stopping')
    expect(reducer(stopping, actions.startFailed('hiba')).error).toBeNull()
  })

  it('reflects external interruptions and retains errors through stop completion', () => {
    const recording = reducer(reducer(initialState, actions.start()), actions.started())
    const update = { stats: { ...emptyStats(), gaps: 1 }, recording: false, warnings: [], error: null }
    expect(reducer(recording, actions.updated(update)).status).toBe('idle')
    const failed = reducer(recording, actions.updated({ ...update, error: 'Mentési hiba' }))
    expect(reducer(failed, actions.stopped())).toMatchObject({ status: 'error', error: 'Mentési hiba', stats: { gaps: 1 } })
  })
})
