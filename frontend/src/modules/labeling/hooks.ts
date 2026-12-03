import { useCallback, useEffect, useMemo, useRef } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import { bindActionCreators } from '@reduxjs/toolkit'
import { canUndo, newClientId, prefetchUrls, retrainMilestone } from './logic'

/** A frame/pair must be on screen this long before a rating counts (double-tap guard). */
export const MIN_SHOWN_MS = 300

/** True once the item with `id` has been on screen for at least MIN_SHOWN_MS. */
export const shownLongEnough = (shown: { id: number | null; t0: number }, id: number, now: number): boolean =>
  shown.id === id && now - shown.t0 >= MIN_SHOWN_MS
import { selectRoot } from './selectors'
import { actions } from './slice'
import type { LabelMode, LabelStrategy, PairResult } from './types'

/** Warm the browser cache with the next frames so each rating is instant. */
const usePrefetch = (urls: string[]) => {
  const key = urls.join('|')
  const held = useRef<HTMLImageElement[]>([])
  useEffect(() => {
    // Keep references until the next batch so the requests are not dropped.
    held.current = key
      ? key.split('|').map(url => {
          const img = new Image()
          img.decoding = 'async'
          img.src = url
          return img
        })
      : []
  }, [key])
}

/** Controller for the quick-rate screen ("Gyors címkézés"). */
export const useQuickLabel = () => {
  const dispatch = useDispatch()
  // Saga actions (thunk-shaped) are bound like in the settings module.
  const async = useMemo(() => bindActionCreators({
    enter: actions.enter, fetchQueue: actions.fetchQueue, fetchSuspects: actions.fetchSuspects,
  }, dispatch), [dispatch])
  const state = useSelector(selectRoot)
  const current = state.queue[0] ?? null

  // Time on screen per frame (stored with the label for later analysis).
  const shownAt = useRef<{ id: number | null; t0: number }>({ id: null, t0: 0 })
  useEffect(() => {
    shownAt.current = { id: current?.id ?? null, t0: performance.now() }
  }, [current?.id])

  usePrefetch(useMemo(() => prefetchUrls(state.queue), [state.queue]))

  // Pairwise mode: same timing + double-tap guard (aId) as rating.
  const currentPair = state.pairs[0] ?? null
  const pairShownAt = useRef<{ id: number | null; t0: number }>({ id: null, t0: 0 })
  useEffect(() => {
    pairShownAt.current = { id: currentPair?.a.id ?? null, t0: performance.now() }
  }, [currentPair?.a.id])
  usePrefetch(
    useMemo(
      () => state.pairs.slice(1, 3).flatMap(p => [p.a, p.b]).map(it => (it.imageUrl.startsWith('/') ? it.imageUrl : `/${it.imageUrl}`)),
      [state.pairs],
    ),
  )
  const judge = useCallback(
    (result: PairResult) => {
      if (!currentPair) return
      // Double-tap guard: a pair shown for under 300 ms has not been seen yet.
      if (!shownLongEnough(pairShownAt.current, currentPair.a.id, performance.now())) return
      const elapsedMs =
        pairShownAt.current.id === currentPair.a.id ? performance.now() - pairShownAt.current.t0 : undefined
      dispatch(actions.judgePair({ aId: currentPair.a.id, result, clientId: newClientId(), elapsedMs }))
    },
    [currentPair, dispatch],
  )

  const rate = useCallback(
    (rqi: number) => {
      if (!current) return
      // Double-tap guard: the second tap would rate the next, still unseen frame.
      if (!shownLongEnough(shownAt.current, current.id, performance.now())) return
      const elapsedMs = shownAt.current.id === current.id ? performance.now() - shownAt.current.t0 : undefined
      dispatch(actions.rate({ id: current.id, rqi, elapsedMs }))
    },
    [current, dispatch],
  )

  const skip = useCallback(() => {
    if (!current || !shownLongEnough(shownAt.current, current.id, performance.now())) return
    dispatch(actions.skip({ id: current.id }))
  }, [current, dispatch])

  const undoable = canUndo(state.history)
  const undo = useCallback(() => {
    dispatch(actions.undoLast())
  }, [dispatch])

  return {
    enter: async.enter,
    current,
    queueLength: state.queue.length,
    strategy: state.strategy,
    segment: state.segment,
    stats: state.stats,
    sessionRated: state.sessionRated,
    examples: state.examples,
    loading: state.loading,
    exhausted: state.exhausted,
    error: state.error,
    reveal: state.reveal,
    lastResult: state.lastResult,
    canUndo: undoable,
    mode: state.mode,
    setMode: (m: LabelMode) => dispatch(actions.setMode(m)),
    currentPair,
    pairsJudged: state.pairsJudged,
    pairsLoading: state.pairsLoading,
    pairsExhausted: state.pairsExhausted,
    judge,
    undoPair: () => dispatch(actions.undoPair()),
    canUndoPair: state.pairHistory.length > 0,
    retrainMilestone: retrainMilestone(state.stats?.sprintLabelled, state.retrainAck),
    ackRetrain: (m: number) => dispatch(actions.ackRetrain(m)),
    weakSpotsHintSeen: state.weakSpotsHintSeen,
    dismissWeakSpotsHint: () => dispatch(actions.dismissWeakSpotsHint()),
    pendingWrites: state.outbox.length,
    // Skips every segment opened in this session (e.g. one whose frames are all
    // covered by nearby labels, so it stays on the list but has nothing to rate).
    nextSegment: state.suspects?.items.find(
      s => s.id !== state.segmentId && !state.segmentsVisited.includes(s.id)) ?? null,
    segmentEmpty: state.segment?.sampledFrames === 0,
    suspectsLoaded: state.suspects !== null,
    suspectsLoading: state.suspectsLoading,
    suspectsError: state.suspectsError,
    retrySuspects: async.fetchSuspects,
    rate,
    skip,
    undo,
    setStrategy: (s: LabelStrategy) => dispatch(actions.setStrategy(s)),
    toggleReveal: () => dispatch(actions.toggleReveal()),
    clearError: () => dispatch(actions.clearError()),
    retry: () => async.fetchQueue(),
  }
}

/** Guarded page entry always refreshes the list, including after a label pass. */
export const useSuspectSegments = () => {
  const dispatch = useDispatch()
  const fetch = useMemo(() => bindActionCreators(actions.fetchSuspects, dispatch), [dispatch])
  const state = useSelector(selectRoot)
  useEffect(() => { fetch() }, [fetch])
  return {
    data: state.suspects,
    loading: state.suspectsLoading,
    error: state.suspectsError,
    retry: fetch,
  }
}
