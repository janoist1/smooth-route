import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { Provider } from 'react-redux'
import { combineReducers, configureStore } from '@reduxjs/toolkit'
import createSagaMiddleware from 'redux-saga'
import { all, delay } from 'redux-saga/effects'
import { rqiValue } from 'modules/ui'
import type { SuspectSegmentList } from '../types'
import { RequireAdmin } from '../../auth/RequireAdmin'
import { ViewerContext } from '../../auth/viewerContext'
import { MemoryRouter } from 'react-router-dom'

const segment = (id: string, roadName: string, area: 'BUDAPEST' | 'OTHER' = 'BUDAPEST') => ({
  id, roadName, area, highway: 'primary', lengthM: 150, nImages: 5, rqi: rqiValue('fair'),
  score: 3.4, estimatedFrames: 4,
})
let items = [segment('1:0', 'Károly körút'), segment('1:1', 'Károly körút'),
  segment('2:0', ' '), segment('3:0', 'Fő út', 'OTHER')]
let requests = 0
let failure = false

vi.mock('../../graphql', () => ({
  gql: (source: string) => source,
  *gqlQuery() {
    requests++
    yield delay(1)
    if (failure) throw new Error('A lista nem elérhető')
    const data: SuspectSegmentList = {
      items,
      totals: (['BUDAPEST', 'OTHER'] as const).map(area => ({
        area, count: items.filter(s => s.area === area).length,
        estimatedFrames: items.filter(s => s.area === area).reduce((sum, s) => sum + s.estimatedFrames, 0),
      })),
    }
    return { suspectSegments: data }
  },
}))

const { default: reducer } = await import('../slice')
const { default: sagas } = await import('../sagas')
const { SuspectSegmentsView } = await import('./SuspectSegmentsView')

const setup = () => {
  const middleware = createSagaMiddleware()
  const store = configureStore({ reducer: combineReducers({ labeling: reducer }), middleware: gdm => gdm().concat(middleware) })
  const task = middleware.run(function* () { yield all(sagas) })
  const view = <Provider store={store}><SuspectSegmentsView labelHref={id => `/training/quick?segment=${encodeURIComponent(id)}`} /></Provider>
  return { view, task }
}

describe('SuspectSegmentsView', () => {
  afterEach(() => {
    cleanup()
    items = [segment('1:0', 'Károly körút'), segment('1:1', 'Károly körút'),
      segment('2:0', ' '), segment('3:0', 'Fő út', 'OTHER')]
    requests = 0
    failure = false
  })

  it('renders area summaries, road groups, canonical labels and segment links; refreshes on remount', async () => {
    const { view, task } = setup()
    try {
      const { unmount } = render(view)
      expect(screen.getByRole('heading', { name: 'Gyanús szakaszok' })).toBeInTheDocument()
      const budapest = within(await screen.findByRole('region', { name: 'Budapest' }))
      const other = within(screen.getByRole('region', { name: 'Budapesten kívül' }))
      expect(budapest.getByText('3 szakasz · kb. 12 kép · ~1 perc')).toBeInTheDocument()
      expect(other.getByText('1 szakasz · kb. 4 kép · ~0 perc')).toBeInTheDocument()
      expect(budapest.getAllByRole('heading', { level: 3 })).toHaveLength(2)
      expect(budapest.getByRole('heading', { name: 'Károly körút (2)' })).toBeInTheDocument()
      expect(budapest.getByRole('heading', { name: 'Névtelen út (1)' })).toBeInTheDocument()
      expect(budapest.getAllByText('150 m · modell: Közepes (3,40)')).toHaveLength(3)
      expect(budapest.getByRole('link', { name: 'Címkézés: Károly körút, 1:1' })).toHaveAttribute('href', '/training/quick?segment=1%3A1')
      expect(other.getByRole('link', { name: 'Címkézés: Fő út, 3:0' })).toHaveAttribute('href', '/training/quick?segment=3%3A0')
      unmount()
      items = [] // All checked in the meantime; the old list must disappear.
      render(view)
      expect(await screen.findAllByText('Nincs több gyanús szakasz.')).toHaveLength(2)
      expect(screen.queryAllByRole('link')).toHaveLength(0)
      expect(requests).toBe(2)
    } finally { task.cancel() }
  })

  it('shows a load failure with a working retry', async () => {
    const { view, task } = setup()
    failure = true
    try {
      render(view)
      expect(await screen.findByRole('alert')).toHaveTextContent('A lista nem elérhető')
      failure = false
      fireEvent.click(screen.getByRole('button', { name: 'Újrapróbálás' }))
      expect(await screen.findByRole('region', { name: 'Budapest' })).toBeInTheDocument()
    } finally { task.cancel() }
  })

  it('makes no list request before the admin guard mounts the page', async () => {
    const { view, task } = setup()
    try {
      render(<MemoryRouter><ViewerContext.Provider value={{ viewer: null, isAdmin: false, loading: false }}>
        <RequireAdmin>{view}</RequireAdmin>
      </ViewerContext.Provider></MemoryRouter>)
      expect(requests).toBe(0)
      expect(screen.queryByRole('heading', { name: 'Gyanús szakaszok' })).not.toBeInTheDocument()
    } finally { task.cancel() }
  })
})
