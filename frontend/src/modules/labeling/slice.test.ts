import { describe, expect, it } from 'vitest'
import reducer, { actions, initialState } from './slice'
import type { LabelingState, LabelQueuePage, QueueItem } from './types'
import { rqiValue } from '../ui'
import type { LabelStrategy } from './types'

const item = (id: number, extra: Partial<QueueItem> = {}): QueueItem => ({
  id,
  imageUrl: `images/sv_${id}_x.jpg`,
  latitude: 47.5,
  longitude: 19.05,
  streetViewUrl: 'https://example.invalid',
  reason: 'diverse',
  area: 'budapest',
  cellLabels: 0,
  modelRqi: 2,
  modelScore: 2.1,
  ...extra,
})

const stats = { totalLabelled: 100, labelledToday: 5, eligible: 1000, scored: 900, rechecked: 0 }

const withQueue = (ids: number[], extra: Partial<LabelingState> = {}): LabelingState => ({
  ...initialState,
  queue: ids.map(id => item(id)),
  stats: { ...stats },
  ...extra,
})

const page = (ids: number[], strategy: LabelQueuePage['strategy'] = 'MIXED'): LabelQueuePage => ({
  strategy,
  items: ids.map(id => item(id)),
  stats: { ...stats, totalLabelled: 200 },
})

describe('segment sessions', () => {
  const enterSegment = (id = '57403752:2') => actions.enter.pending('entry', id)
  const segmentPage = (ids: number[], segmentId = '57403752:2'): LabelQueuePage => ({
    ...page(ids), segmentId, segment: { id: segmentId, roadName: 'Károly körút', totalFrames: 24, sampledFrames: 4, spacingM: 50 },
  })

  it('replaces an existing queue, rejects late pages, and restores ordinary queue scope', () => {
    let s = reducer(withQueue([99], { strategy: 'WEAK_SPOTS', reveal: true, mode: 'pair' }), enterSegment())
    expect(s).toMatchObject({ queue: [], segmentId: '57403752:2', reveal: false, mode: 'rate', strategy: 'WEAK_SPOTS' })
    s = reducer(s, actions.fetchQueue.fulfilled(page([99], 'WEAK_SPOTS'), 'old', undefined))
    expect(s.queue).toEqual([])
    s = reducer(s, actions.fetchQueue.fulfilled({ ...segmentPage([7]), strategy: 'WEAK_SPOTS' }, 'new', undefined))
    expect(s.queue[0].id).toBe(7)
    s = reducer(s, actions.enter.pending('general', undefined))
    expect(s).toMatchObject({ segmentId: null, segment: null, queue: [], segmentSeen: [], strategy: 'WEAK_SPOTS' })
    s = reducer(s, actions.fetchQueue.fulfilled({ ...segmentPage([8]), strategy: 'WEAK_SPOTS' }, 'late', undefined))
    expect(s.queue).toEqual([])
  })

  it('remembers every segment opened in the session, once', () => {
    let s = reducer(withQueue([]), enterSegment())
    s = reducer(s, actions.enter.pending('a', 'other:0'))
    s = reducer(s, enterSegment())
    s = reducer(s, actions.enter.pending('general', undefined))
    expect(s.segmentsVisited).toEqual(['57403752:2', 'other:0'])
  })

  it('ignores stored skips, retains them on undo, and resets visited frames on reopening', () => {
    let s = reducer(withQueue([], { skipped: [7] }), enterSegment())
    s = reducer(s, actions.fetchQueue.fulfilled(segmentPage([7, 8]), 'page', undefined))
    expect(s.queue.map(it => it.id)).toEqual([7, 8])
    s = reducer(s, actions.skip({ id: 7 }))
    expect(s.segmentSeen).toEqual([7])
    s = reducer(s, actions.undoLast())
    expect(s.segmentSeen).toEqual([])
    expect(s.skipped).toEqual([7])
    s = reducer(s, actions.skip({ id: 7 }))
    s = reducer(s, enterSegment())
    expect(s.segmentSeen).toEqual([])
    expect(s.queue).toEqual([])
  })

  it('remembers visited segment frames beyond the undo history and excludes them from refills', () => {
    const ids = Array.from({ length: 60 }, (_, i) => i + 1)
    let s = reducer(withQueue([]), enterSegment())
    s = reducer(s, actions.fetchQueue.fulfilled(segmentPage(ids), 'page', undefined))
    ids.forEach(id => { s = reducer(s, actions.skip({ id })) })
    expect(s.history.length).toBeLessThan(ids.length)
    expect(s.segmentSeen).toEqual(ids)
    s = reducer(s, actions.fetchQueue.fulfilled(segmentPage(ids), 'refill', undefined))
    expect(s.queue).toEqual([])
    expect(s.exhausted).toBe(true)
  })
})

describe('rating', () => {
  it.each<LabelStrategy>(['SPRINT', 'WEAK_SPOTS'])('bumps sprint progress in %s and rolls it back on undo or failure', strategy => {
    const start = withQueue([1, 2], { strategy, stats: { ...stats, sprintLabelled: 199, sprintTarget: 200 } })
    const rated = reducer(start, actions.rate({ id: 1, rqi: rqiValue('fair') }))
    expect(rated.stats?.sprintLabelled).toBe(200)
    const switched = reducer(rated, actions.setStrategy('MIXED'))
    expect(reducer(switched, actions.undoLast()).stats?.sprintLabelled).toBe(199)
    expect(reducer(switched, actions.writeFailed({ seq: rated.outbox[0].seq, message: 'down' })).stats?.sprintLabelled).toBe(199)
  })
  it('advances the queue, records history, queues a save and counts optimistically', () => {
    const s = reducer(withQueue([1, 2]), actions.rate({ id: 1, rqi: 3, elapsedMs: 1200 }))
    expect(s.queue.map(i => i.id)).toEqual([2])
    expect(s.history).toHaveLength(1)
    expect(s.history[0]).toMatchObject({ kind: 'rated', rqi: 3, status: 'saving' })
    expect(s.outbox).toEqual([
      expect.objectContaining({ kind: 'save', id: 1, rqi: 3, reason: 'diverse', revealed: false, elapsedMs: 1200 }),
    ])
    expect(s.sessionRated).toBe(1)
    expect(s.stats).toMatchObject({ totalLabelled: 101, labelledToday: 6 })
    expect(s.lastResult?.item.id).toBe(1)
  })

  it('accepts every scale level, including one the model never predicts', () => {
    const s = reducer(withQueue([1, 2]), actions.rate({ id: 1, rqi: 5 }))
    expect(s.outbox[0]).toMatchObject({ kind: 'save', rqi: 5 })
  })

  it('a re-check replaces a label: it does not inflate the label counters', () => {
    let s = reducer(withQueue([1, 2]), actions.setStrategy('RECHECK'))
    expect(s.queue).toEqual([]) // no new-label frame is left on screen in re-check mode
    s = reducer({ ...s, queue: [item(1, { reason: 'recheck_suspicious' }), item(2)] }, actions.rate({ id: 1, rqi: 2 }))
    expect(s.stats).toMatchObject({ totalLabelled: 100, labelledToday: 5 })
    expect(s.outbox[0]).toMatchObject({ kind: 'save', strategy: 'RECHECK' })
    expect(s.sessionRated).toBe(1)
    s = reducer(s, actions.undoLast())
    expect(s.stats).toMatchObject({ totalLabelled: 100, labelledToday: 5 })
    expect(s.outbox.map(w => w.kind)).toEqual(['save', 'undo'])
    // A new frame rated while in re-check mode still counts as a new label.
    s = reducer({ ...s, queue: [item(9)] }, actions.rate({ id: 9, rqi: 2 }))
    expect(s.stats?.totalLabelled).toBe(101)
  })

  it('ignores a double tap (stale id) so the next frame is not rated by accident', () => {
    let s = reducer(withQueue([1, 2]), actions.rate({ id: 1, rqi: 3 }))
    s = reducer(s, actions.rate({ id: 1, rqi: 4 }))
    expect(s.queue.map(i => i.id)).toEqual([2])
    expect(s.outbox).toHaveLength(1)
  })

  it('remembers whether the model was visible before rating', () => {
    let s = reducer(withQueue([1]), actions.toggleReveal())
    s = reducer(s, actions.rate({ id: 1, rqi: 2 }))
    expect(s.outbox[0]).toMatchObject({ revealed: true })
  })
})

describe('skip and undo', () => {
  it('skips without a server write and remembers the id', () => {
    const s = reducer(withQueue([1, 2]), actions.skip({ id: 1 }))
    expect(s.queue.map(i => i.id)).toEqual([2])
    expect(s.skipped).toEqual([1])
    expect(s.outbox).toEqual([])
  })

  it('undo of a skip brings the frame back and forgets the skip', () => {
    let s = reducer(withQueue([1, 2]), actions.skip({ id: 1 }))
    s = reducer(s, actions.undoLast())
    expect(s.queue.map(i => i.id)).toEqual([1, 2])
    expect(s.skipped).toEqual([])
    expect(s.outbox).toEqual([])
  })

  it('undo of a rating brings the frame back and queues a server revert after the save', () => {
    let s = reducer(withQueue([1, 2]), actions.rate({ id: 1, rqi: 3 }))
    s = reducer(s, actions.undoLast())
    expect(s.queue.map(i => i.id)).toEqual([1, 2])
    expect(s.outbox.map(w => w.kind)).toEqual(['save', 'undo'])
    expect(s.sessionRated).toBe(0)
    expect(s.stats).toMatchObject({ totalLabelled: 100, labelledToday: 5 })
  })

  it('undo on an empty history is a no-op', () => {
    const s0 = withQueue([1])
    expect(reducer(s0, actions.undoLast())).toEqual(s0)
  })
})

describe('server acknowledgements', () => {
  it('marks a save done and drops it from the outbox', () => {
    let s = reducer(withQueue([1, 2]), actions.rate({ id: 1, rqi: 3 }))
    const seq = s.outbox[0].seq
    s = reducer(s, actions.writeDone({ seq }))
    expect(s.outbox).toEqual([])
    expect(s.history[0]).toMatchObject({ status: 'saved' })
  })

  it('a failed save puts the frame back on screen and reverts the counters', () => {
    let s = reducer(withQueue([1, 2]), actions.rate({ id: 1, rqi: 3 }))
    s = reducer(s, actions.writeFailed({ seq: s.outbox[0].seq, message: 'boom' }))
    expect(s.queue.map(i => i.id)).toEqual([1, 2])
    expect(s.history).toEqual([])
    expect(s.sessionRated).toBe(0)
    expect(s.stats?.totalLabelled).toBe(100)
    expect(s.error).toContain('boom')
  })

  it('a failed save drops its queued undo without duplicating the restored frame', () => {
    let s = reducer(withQueue([1, 2]), actions.rate({ id: 1, rqi: 3 }))
    const saveSeq = s.outbox[0].seq
    s = reducer(s, actions.undoLast())
    s = reducer(s, actions.writeFailed({ seq: saveSeq, message: 'boom' }))
    expect(s.outbox).toEqual([])
    expect(s.queue.map(i => i.id)).toEqual([1, 2])
    expect(s.history).toEqual([])
    expect(s.sessionRated).toBe(0)
    expect(s.stats).toMatchObject({ totalLabelled: 100, labelledToday: 5 })
  })

  it('a failed save preserves the undo belonging to a later re-rate of the same frame', () => {
    let s = reducer(withQueue([1, 2]), actions.rate({ id: 1, rqi: 3 }))
    const failedSeq = s.outbox[0].seq
    s = reducer(s, actions.undoLast())
    s = reducer(s, actions.rate({ id: 1, rqi: 4 }))
    const laterSave = s.outbox[2]
    s = reducer(s, actions.undoLast())
    const laterUndo = s.outbox[3]
    s = reducer(s, actions.writeFailed({ seq: failedSeq, message: 'boom' }))
    expect(s.outbox).toEqual([laterSave, laterUndo])
    expect(laterUndo).toMatchObject({ kind: 'undo', saveSeq: laterSave.seq })
    expect(s.queue.map(i => i.id)).toEqual([1, 2])
    expect(s.sessionRated).toBe(0)
  })

  it('a failed undo keeps the screen as is and explains the label stayed', () => {
    let s = reducer(withQueue([1, 2]), actions.rate({ id: 1, rqi: 3 }))
    s = reducer(s, actions.undoLast())
    const undoSeq = s.outbox[1].seq
    s = reducer(s, actions.writeFailed({ seq: undoSeq, message: 'down' }))
    expect(s.queue.map(i => i.id)).toEqual([1, 2])
    expect(s.error).toContain('megmaradt')
  })
})

describe('queue pages', () => {
  it('appends new frames, skipping held ones, and takes server stats when idle', () => {
    let s = withQueue([1], { skipped: [7] })
    s = reducer(s, { type: 'labeling/fetchQueue/fulfilled', payload: page([1, 7, 8, 9]) })
    expect(s.queue.map(i => i.id)).toEqual([1, 8, 9])
    expect(s.exhausted).toBe(false)
    expect(s.stats?.totalLabelled).toBe(200)
  })

  it('keeps optimistic stats while writes are in flight', () => {
    let s = reducer(withQueue([1, 2]), actions.rate({ id: 1, rqi: 3 }))
    s = reducer(s, { type: 'labeling/fetchQueue/fulfilled', payload: page([5]) })
    expect(s.stats?.totalLabelled).toBe(101)
  })

  it('marks the strategy exhausted when a page brings nothing new', () => {
    const s = reducer(withQueue([1]), { type: 'labeling/fetchQueue/fulfilled', payload: page([1]) })
    expect(s.exhausted).toBe(true)
  })

  it('drops a page of the previous strategy after a switch', () => {
    let s = reducer(withQueue([1, 2, 3]), actions.setStrategy('UNCERTAIN'))
    expect(s.queue.map(i => i.id)).toEqual([1])
    s = reducer(s, { type: 'labeling/fetchQueue/fulfilled', payload: page([8, 9], 'MIXED') })
    expect(s.queue.map(i => i.id)).toEqual([1])
  })
})
