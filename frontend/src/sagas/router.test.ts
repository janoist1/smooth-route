import { describe, expect, it, vi } from 'vitest'
import { runSaga, stdChannel } from 'redux-saga'
import { all } from 'redux-saga/effects'

vi.mock('modules/app', () => ({ waitForAppStart: vi.fn() }))
import sagas from './router'
import { roadsActions } from 'modules/map'
import { writeDone } from 'modules/labeling/slice'

describe('quick-label routing', () => {
  it('does not dispatch admin label loading from an anonymous deep link', async () => {
    const channel = stdChannel()
    const dispatch = vi.fn()
    const task = runSaga({ channel, dispatch }, function* () { yield all(sagas) })
    try {
      channel.put({ type: 'ROUTER/LOCATION_CHANGE', payload: { pathname: '/training/quick', search: '' } })
      await Promise.resolve()
      expect(dispatch).not.toHaveBeenCalled()
    } finally { task.cancel() }
  })

  it('waits for label writes before refetching the segment layer and selected frames', async () => {
    const channel = stdChannel()
    const selected = { id: '57403752:2' }
    const state = {
      labeling: { outbox: [{ seq: 1 }] },
      map: { viewport: { center: [47.5, 19.05], zoom: 16 } },
      roads: { supported: true, selected },
    }
    const segments = vi.spyOn(roadsActions, 'fetchSegments')
    const frames = vi.spyOn(roadsActions, 'fetchSegmentFrames')
    const task = runSaga({ channel, dispatch: vi.fn(), getState: () => state }, function* () { yield all(sagas) })
    try {
      channel.put({ type: 'ROUTER/LOCATION_CHANGE', payload: { pathname: '/', search: '' } })
      await Promise.resolve()
      expect(segments).not.toHaveBeenCalled()
      expect(frames).not.toHaveBeenCalled()
      state.labeling.outbox = []
      channel.put(writeDone({ seq: 1 }))
      await Promise.resolve()
      expect(segments).toHaveBeenCalledOnce()
      expect(frames).toHaveBeenCalledWith(selected)
    } finally {
      task.cancel()
      segments.mockRestore()
      frames.mockRestore()
    }
  })
})
