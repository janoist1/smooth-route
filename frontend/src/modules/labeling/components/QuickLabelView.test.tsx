// The page renders one big button per level of the shared RQI scale (name
// first) and a tap stores that level's value.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, createEvent, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { Provider } from 'react-redux'
import { MemoryRouter } from 'react-router-dom'
import { combineReducers, configureStore } from '@reduxjs/toolkit'
import createSagaMiddleware from 'redux-saga'
import { all, delay } from 'redux-saga/effects'
import { RQI_LEVELS, fromSeverity, rqiValue } from '../../ui'
import { RequireAdmin } from '../../auth/RequireAdmin'
import { ViewerContext } from '../../auth/viewerContext'

const saved: unknown[] = []
const queried: unknown[] = []
let suspectIds = ['57403752:2', 'next-budapest', 'next-other']
let mutationDelay = 1
let failSuspects = false

vi.mock('../../graphql', () => ({
  gql: (source: string) => source,
  *gqlQuery(options: { query: string; variables?: { strategy?: string; segmentId?: string; excludeIds?: number[] } }) {
    queried.push(options)
    yield delay(1)
    if (options.query.includes('suspectSegments')) {
      if (failSuspects) throw new Error('Szakaszlista nem elérhető')
      return { suspectSegments: {
        items: suspectIds.map(id => ({ id, roadName: 'Út', highway: 'primary', lengthM: 150,
          nImages: 5, rqi: rqiValue('fair'), score: fromSeverity(2.6),
          area: id === 'next-other' ? 'OTHER' : 'BUDAPEST', estimatedFrames: 4 })),
        totals: [],
      } }
    }
    if (options.query.includes('labelExamples')) return { labelExamples: [] }
    return {
      labelQueue: {
        strategy: options.variables?.strategy ?? 'MIXED',
        segment: options.variables?.segmentId ? {
          id: options.variables.segmentId, roadName: 'Károly körút', totalFrames: 24, sampledFrames: 4, spacingM: 50,
        } : null,
        items: (options.variables?.strategy === 'WEAK_SPOTS' && !options.variables.segmentId ? [17, 18, 19] : [7, 8])
          .filter(id => !options.variables?.excludeIds?.includes(id)).map(id => ({
          id,
          imageUrl: `images/sv_${id}_x.jpg`,
          latitude: 47.5,
          longitude: 19.05,
          streetViewUrl: 'https://example.invalid',
          reason: options.variables?.segmentId ? (id === 8 ? 'recheck_segment' : 'segment')
            : options.variables?.strategy === 'WEAK_SPOTS' ? 'weak_spots' : 'diverse',
          area: 'budapest',
          cellLabels: 0,
          // the API sends canonical values; the model said Jó (severity 2.1)
          modelRqi: rqiValue('good'),
          modelScore: fromSeverity(2.1),
        })),
        stats: { totalLabelled: 10, labelledToday: 0, eligible: 2, scored: 2, rechecked: 0,
                 sprintLabelled: 199, sprintTarget: 1000 },
      },
    }
  },
  *gqlMutate(options: { variables: unknown }) {
    yield delay(mutationDelay)
    saved.push(options.variables)
    return {
      quickLabel: { pointId: 7, rqi: RQI_LEVELS[RQI_LEVELS.length - 1].value, totalLabelled: 11, labelledToday: 1 },
    }
  },
}))

const { default: reducer, actions } = await import('../slice')
const { default: sagas } = await import('../sagas')
const { QuickLabelView } = await import('./QuickLabelView')

describe('QuickLabelView', () => {
  afterEach(() => {
    cleanup()
    suspectIds = ['57403752:2', 'next-budapest', 'next-other']
    mutationDelay = 1
    failSuspects = false
  })
  it('loads a segment through the hook, keeps relabelling blind, and supports undo and map return', async () => {
    window.localStorage.clear()
    window.localStorage.setItem('quickLabel.strategy', 'WEAK_SPOTS')
    window.localStorage.setItem('quickLabel.skipped', '[7,8]')
    const middleware = createSagaMiddleware()
    const store = configureStore({ reducer: combineReducers({ labeling: reducer }), middleware: gdm => gdm().concat(middleware) })
    const task = middleware.run(function* () { yield all(sagas) })
    const onBack = vi.fn()
    const onNextSegment = vi.fn()
    const onSegmentList = vi.fn()
    try {
      render(<Provider store={store}><QuickLabelView segmentId="57403752:2" onBack={onBack}
        onNextSegment={onNextSegment} onSegmentList={onSegmentList} /></Provider>)
      await act(async () => { await new Promise(r => setTimeout(r, 400)) })
      expect(queried).toContainEqual(expect.objectContaining({
        variables: { strategy: 'WEAK_SPOTS', limit: 20, excludeIds: [], segmentId: '57403752:2' },
      }))
      expect(screen.getByText('Károly körút · 4 / 24 kép (50 m-enként)')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Páros' })).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Gyenge pontok' })).not.toBeInTheDocument()
      expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()
      expect(screen.queryByText(/Modell: /)).not.toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: /Kihagyás/ }))
      expect(store.getState().labeling.queue[0].id).toBe(8)
      fireEvent.click(screen.getByRole('button', { name: /Visszavonás/ }))
      expect(store.getState().labeling.queue[0].id).toBe(7)
      await act(async () => { await new Promise(r => setTimeout(r, 350)) })
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Jó' }))
        await new Promise(r => setTimeout(r, 350))
      })
      expect(saved).toContainEqual(expect.objectContaining({ input: expect.objectContaining({
        pointId: 7, strategy: 'segment', reason: 'segment', revealedModel: false,
      }) }))
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Jó' }))
        await new Promise(r => setTimeout(r, 30))
      })
      expect(saved).toContainEqual(expect.objectContaining({ input: expect.objectContaining({
        pointId: 8, strategy: 'segment', reason: 'recheck_segment', revealedModel: false,
      }) }))
      expect(screen.getByText('Ezen az útszakaszon most nincs több címkézhető kép.')).toBeInTheDocument()
      expect(store.getState().labeling.stats?.totalLabelled).toBe(11)
      expect(store.getState().labeling.stats?.sprintLabelled).toBe(199)
      const rateRow = ['Nagyon rossz', 'Rossz', 'Közepes', 'Jó', 'Kiváló']
        .map(name => screen.getByRole('button', { name }))
      // Ascending number order, left to right (1 … 5).
      rateRow.slice(1).forEach((btn, i) =>
        expect(rateRow[i].compareDocumentPosition(btn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy())
      await screen.findByRole('button', { name: /Következő szakasz →/ })
      fireEvent.keyDown(window, { key: 'Enter' })
      expect(onNextSegment).toHaveBeenCalledWith('next-budapest')
      fireEvent.click(screen.getByRole('button', { name: /Következő szakasz →/ }))
      expect(onNextSegment).toHaveBeenCalledTimes(2)
      fireEvent.click(screen.getByRole('button', { name: 'Vissza a listához' }))
      expect(onSegmentList).toHaveBeenCalledOnce()
      fireEvent.click(screen.getByRole('button', { name: 'Vissza a térképre' }))
      expect(onBack).toHaveBeenCalledOnce()
    } finally {
      task.cancel()
      window.localStorage.clear()
      saved.length = 0
      queried.length = 0
    }
  })
  it.each([{ ids: [] }, { ids: ['57403752:2'] }])('reports no next segment when only these suspects remain: $ids', async ({ ids }) => {
    suspectIds = ids
    const middleware = createSagaMiddleware()
    const store = configureStore({ reducer: combineReducers({ labeling: reducer }), middleware: gdm => gdm().concat(middleware) })
    const task = middleware.run(function* () { yield all(sagas) })
    try {
      render(<Provider store={store}><QuickLabelView segmentId="57403752:2" onBack={() => {}} /></Provider>)
      await screen.findByRole('img', { name: 'Street View kép #7' })
      act(() => { store.dispatch(actions.skip({ id: 7 })); store.dispatch(actions.skip({ id: 8 })) })
      expect(await screen.findByText('Nincs több gyanús szakasz.')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: /Következő szakasz →/ })).not.toBeInTheDocument()
    } finally { task.cancel() }
  })

  it('fetches the next suspect after slow saves, and retries a list failure', async () => {
    queried.length = 0
    mutationDelay = 80
    failSuspects = true
    const middleware = createSagaMiddleware()
    const store = configureStore({ reducer: combineReducers({ labeling: reducer }), middleware: gdm => gdm().concat(middleware) })
    const task = middleware.run(function* () { yield all(sagas) })
    try {
      render(<Provider store={store}><QuickLabelView segmentId="57403752:2" onBack={() => {}} /></Provider>)
      await screen.findByRole('img', { name: 'Street View kép #7' })
      act(() => {
        store.dispatch(actions.rate({ id: 7, rqi: rqiValue('good') }))
        store.dispatch(actions.rate({ id: 8, rqi: rqiValue('good') }))
      })
      expect(screen.queryByRole('button', { name: /Következő szakasz →/ })).not.toBeInTheDocument()
      expect(queried.some(q => (q as { query: string }).query.includes('suspectSegments'))).toBe(false)
      expect(await screen.findByText('Szakaszlista nem elérhető')).toBeInTheDocument()
      expect(store.getState().labeling.outbox).toEqual([])
      expect(screen.queryByText('Nincs több gyanús szakasz.')).not.toBeInTheDocument()
      failSuspects = false
      fireEvent.click(screen.getByRole('button', { name: 'Újrapróbálás' }))
      await waitFor(() => expect(screen.getByRole('button', { name: /Következő szakasz →/ })).toBeInTheDocument())
    } finally { task.cancel() }
  })
  it('switches Gyenge pontok to the right queue, shows the hint once, and shares sprint/skip/undo', async () => {
    window.localStorage.clear()
    const middleware = createSagaMiddleware()
    const store = configureStore({ reducer: combineReducers({ labeling: reducer }), middleware: gdm => gdm().concat(middleware) })
    const task = middleware.run(function* () { yield all(sagas) })
    try {
      render(<Provider store={store}><QuickLabelView onBack={() => {}} /></Provider>)
      await act(async () => { await new Promise(r => setTimeout(r, 30)) })
      fireEvent.click(screen.getByRole('button', { name: 'Modell' }))
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Gyenge pontok' }))
        await new Promise(r => setTimeout(r, 400))
      })
      expect(screen.getByRole('button', { name: 'Gyenge pontok' })).toHaveAttribute('aria-pressed', 'true')
      expect(queried).toContainEqual(expect.objectContaining({
        variables: { strategy: 'WEAK_SPOTS', limit: 20, excludeIds: [] },
      }))
      expect(store.getState().labeling.queue.map(it => it.id)).toEqual([17, 18, 19])
      expect(screen.queryByText(/Modell: /)).toBeNull()
      expect(screen.getByText(/Itt azok a képek jönnek/)).toBeInTheDocument()
      expect(window.localStorage.getItem('quickLabel.weakSpotsHintSeen')).toBe('true')
      expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '199')
      fireEvent.click(screen.getByRole('button', { name: /Kihagyás/ }))
      expect(store.getState().labeling.queue[0].id).toBe(18)
      fireEvent.click(screen.getByRole('button', { name: /Visszavonás/ }))
      expect(store.getState().labeling.queue[0].id).toBe(17)
      await act(async () => { await new Promise(r => setTimeout(r, 350)) })
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Jó' }))
        await new Promise(r => setTimeout(r, 20))
      })
      expect(saved).toContainEqual(expect.objectContaining({ input: expect.objectContaining({
        pointId: 17, rqi: rqiValue('good'), strategy: 'weak_spots', reason: 'weak_spots', revealedModel: false,
      }) }))
      expect(store.getState().labeling.stats?.sprintLabelled).toBe(200)
      fireEvent.click(screen.getByRole('button', { name: /Visszavonás/ }))
      expect(store.getState().labeling.stats?.sprintLabelled).toBe(199)
      fireEvent.click(screen.getByRole('button', { name: 'Vegyes' }))
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Gyenge pontok' }))
        await new Promise(r => setTimeout(r, 20))
      })
      expect(screen.queryByText(/Itt azok a képek jönnek/)).toBeNull()
    } finally {
      task.cancel()
      window.localStorage.clear()
      saved.length = 0
      queried.length = 0
    }
  })
  it('shows one name-first button per scale level and stores the tapped level', async () => {
    window.localStorage.clear()
    const sagaMiddleware = createSagaMiddleware()
    const store = configureStore({
      reducer: combineReducers({ labeling: reducer }),
      middleware: gdm => gdm({ serializableCheck: false }).concat(sagaMiddleware),
    })
    sagaMiddleware.run(function* () {
      yield all(sagas)
    })
    render(
      <Provider store={store}>
        <QuickLabelView onBack={() => {}} />
      </Provider>,
    )
    await act(async () => {
      // longer than the 300 ms double-tap guard
      await new Promise(r => setTimeout(r, 400))
    })

    // The model's guess is not on screen before rating (anchoring bias).
    expect(screen.queryByText(/Modell: /)).toBeNull()

    for (const level of RQI_LEVELS) {
      expect(screen.getByRole('button', { name: level.label_hu })).toBeInTheDocument()
    }
    // The mocked backend sends no examples: every level says so instead of a picture.
    expect(screen.getAllByText('még nincs példa')).toHaveLength(RQI_LEVELS.length)
    fireEvent.click(screen.getByRole('button', { name: 'Skála és példák' }))
    const rubric = within(screen.getByRole('dialog', { name: 'Értékelési skála' }))
    expect(rubric.queryAllByRole('img')).toHaveLength(0)
    expect(rubric.getAllByText('még nincs példa')).toHaveLength(RQI_LEVELS.length)
    for (const level of RQI_LEVELS) {
      expect(rubric.getByText(level.rubric_hu)).toBeInTheDocument()
    }
    fireEvent.click(rubric.getByRole('button', { name: 'Bezárás' }))
    const worst = RQI_LEVELS[RQI_LEVELS.length - 1]
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: worst.label_hu }))
      await new Promise(r => setTimeout(r, 50))
    })
    expect(saved).toEqual([expect.objectContaining({ input: expect.objectContaining({ pointId: 7, rqi: worst.value }) })])
    // After rating, the previous frame's model guess is revealed.
    expect(screen.getByText(/Modell: Jó/)).toBeInTheDocument()
  })

  it('a held key rates nothing and a double tap within 300 ms rates one frame', async () => {
    // The previous test's view must not answer the same window key events.
    cleanup()
    window.localStorage.clear()
    const sagaMiddleware = createSagaMiddleware()
    const store = configureStore({
      reducer: combineReducers({ labeling: reducer }),
      middleware: gdm => gdm({ serializableCheck: false }).concat(sagaMiddleware),
    })
    sagaMiddleware.run(function* () {
      yield all(sagas)
    })
    render(
      <Provider store={store}>
        <QuickLabelView onBack={() => {}} />
      </Provider>,
    )
    await act(async () => {
      await new Promise(r => setTimeout(r, 400))
    })
    const before = saved.length
    const key = String(RQI_LEVELS[0].value)

    // Auto-repeat events of a held key are ignored.
    await act(async () => {
      for (let i = 0; i < 5; i++) fireEvent.keyDown(window, { key, repeat: true })
      await new Promise(r => setTimeout(r, 50))
    })
    expect(saved.length).toBe(before)

    // Two quick presses: the second lands on the next frame, shown for under 300 ms.
    await act(async () => {
      fireEvent.keyDown(window, { key })
    })
    await act(async () => {
      fireEvent.keyDown(window, { key })
      await new Promise(r => setTimeout(r, 50))
    })
    expect(saved.length).toBe(before + 1)
    expect(saved[before]).toEqual(expect.objectContaining({ input: expect.objectContaining({ pointId: 7 }) }))
  })

  it('loads on guarded admin mount while an anonymous deep link makes no label queries', async () => {
    const middleware = createSagaMiddleware()
    const store = configureStore({ reducer: combineReducers({ labeling: reducer }), middleware: gdm => gdm().concat(middleware) })
    const task = middleware.run(function* () { yield all(sagas) })
    const view = (isAdmin: boolean) => (
      <Provider store={store}>
        <MemoryRouter initialEntries={['/training/quick']}>
          <ViewerContext.Provider value={{ viewer: null, isAdmin, loading: false }}>
            <RequireAdmin><QuickLabelView onBack={() => {}} /></RequireAdmin>
          </ViewerContext.Provider>
        </MemoryRouter>
      </Provider>
    )
    try {
      const before = queried.length
      const { rerender } = render(view(false))
      expect(queried).toHaveLength(before)
      expect(store.getState().labeling.loading).toBe(false)
      rerender(view(true))
      await act(async () => { await new Promise(r => setTimeout(r, 20)) })
      expect(queried.length).toBeGreaterThan(before)
      expect(store.getState().labeling.queue.map(item => item.id)).toEqual([7, 8])
    } finally { task.cancel() }
  })

  it('blurs a clicked rating button and prevents Space keyup from rating again', async () => {
    const middleware = createSagaMiddleware()
    const store = configureStore({ reducer: combineReducers({ labeling: reducer }), middleware: gdm => gdm().concat(middleware) })
    const task = middleware.run(function* () { yield all(sagas) })
    try {
      render(<Provider store={store}><QuickLabelView onBack={() => {}} /></Provider>)
      await act(async () => { await new Promise(r => setTimeout(r, 400)) })
      const button = screen.getByRole('button', { name: RQI_LEVELS[0].label_hu })
      button.focus()
      fireEvent.click(button)
      expect(document.activeElement).not.toBe(button)
      await act(async () => { await new Promise(r => setTimeout(r, 400)) })
      // A keyboard user may focus it again: Firefox's keyup default must be cancelled.
      button.focus()
      const before = saved.length
      fireEvent.keyDown(button, { key: ' ' })
      const up = createEvent.keyUp(button, { key: ' ', cancelable: true })
      fireEvent(button, up)
      expect(up.defaultPrevented).toBe(true)
      await act(async () => { await new Promise(r => setTimeout(r, 20)) })
      expect(saved).toHaveLength(before)
      expect(store.getState().labeling.queue[0].id).toBe(8)
    } finally { task.cancel() }
  })
})
