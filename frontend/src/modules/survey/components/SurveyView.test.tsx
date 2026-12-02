import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { Provider } from 'react-redux'
import { MemoryRouter } from 'react-router-dom'
import { RequireAdmin } from '../../auth/RequireAdmin'
import { ViewerContext } from '../../auth/viewerContext'
import { createSurveyRuntime } from '../runtime'
import { surveyStorage } from '../storage'
import { surveyRecorder } from '../recorder'
import { emptyStats } from '../types'
import { memoryIndexedDB } from '../testing/fakeIndexedDB'
import { makeSession } from '../testing/fixtures'
import { SurveyView } from './SurveyView'

vi.mock('../recorder', () => ({ surveyRecorder: { activeId: undefined, begin: vi.fn(() => true), ready: vi.fn(async () => {}), stop: vi.fn(async () => {}), snapshot: vi.fn() } }))
vi.mock('../exporter', () => ({ surveyExporter: { prepare: vi.fn(async () => ({ url: 'blob:survey', filename: 'trip.json', shareable: false })), dispose: vi.fn(), share: vi.fn() } }))
const settle = async () => { for (let i = 0; i < 30; i++) await Promise.resolve() }
let runtime: ReturnType<typeof createSurveyRuntime>

beforeEach(() => {
  const fake = memoryIndexedDB()
  vi.stubGlobal('indexedDB', fake.factory)
  vi.stubGlobal('IDBKeyRange', fake.keyRange)
  vi.clearAllMocks()
  vi.mocked(surveyRecorder.snapshot).mockReturnValue({ stats: emptyStats(), recording: true, warnings: [], error: null })
  runtime = createSurveyRuntime()
})
afterEach(() => { cleanup(); runtime.task.cancel(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

describe('survey view through its power hook', () => {
  it('requires consent, starts in the click, displays live data and stops on unmount', async () => {
    const view = render(<Provider store={runtime.store}><SurveyView onBack={() => {}} /></Provider>)
    await act(settle)
    const start = screen.getByRole('button', { name: 'Rögzítés indítása' })
    expect(start).toBeDisabled()
    expect(screen.getByText(/Nem készülnek képek/)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Tartó és elhelyezés (nem kötelező)'), { target: { value: 'szélvédő' } })
    fireEvent.change(screen.getByLabelText('Jármű (nem kötelező)'), { target: { value: 'autó' } })
    fireEvent.click(screen.getByRole('checkbox'))
    await act(async () => { fireEvent.click(start); await settle() })
    expect(surveyRecorder.begin).toHaveBeenCalledWith({ mount: 'szélvédő', vehicle: 'autó' })
    expect(screen.getByText('Rögzítés folyamatban')).toBeInTheDocument()
    await act(async () => {
      runtime.store.dispatch({ type: 'survey/updated', payload: { stats: { ...emptyStats(), rateHz: 60, speed: 10, accuracy: 6, motionSamples: 100 }, recording: true, warnings: ['Tartsd bekapcsolva a képernyőt.'], error: null } })
      await settle()
    })
    expect(screen.getByText('36')).toBeInTheDocument()
    expect(screen.getByText('100')).toBeInTheDocument()
    expect(screen.getByText('Tartsd bekapcsolva a képernyőt.')).toBeInTheDocument()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Rögzítés leállítása' })); await settle() })
    expect(surveyRecorder.stop).toHaveBeenCalledOnce()
    view.unmount()
    expect(surveyRecorder.stop).toHaveBeenCalledTimes(2)
  })

  it('lists interrupted trips, prepares export, and confirms deletion', async () => {
    await surveyStorage.save({ ...makeSession('view-trip'), status: 'interrupted' })
    render(<Provider store={runtime.store}><SurveyView onBack={() => {}} /></Provider>)
    await act(settle)
    const trip = screen.getByText(/megszakadt/).closest('li')!
    await act(async () => { fireEvent.click(within(trip).getByRole('button', { name: 'Exportálás' })); await settle() })
    expect(screen.getByRole('link', { name: 'Fájl letöltése' })).toHaveAttribute('download', 'trip.json')
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    fireEvent.click(within(trip).getByRole('button', { name: 'Törlés' }))
    expect(screen.getByText(/megszakadt/)).toBeInTheDocument()
    confirm.mockReturnValue(true)
    await act(async () => { fireEvent.click(within(trip).getByRole('button', { name: 'Törlés' })); await settle() })
    expect(screen.queryByText(/megszakadt/)).not.toBeInTheDocument()
  })

  it('does not mount or read storage for a non-owner', async () => {
    const read = vi.spyOn(surveyStorage, 'list')
    render(<Provider store={runtime.store}><MemoryRouter><ViewerContext.Provider value={{ viewer: null, isAdmin: false, loading: false }}><RequireAdmin><SurveyView onBack={() => {}} /></RequireAdmin></ViewerContext.Provider></MemoryRouter></Provider>)
    await act(settle)
    expect(read).not.toHaveBeenCalled()
    expect(screen.queryByText('Útfelmérés')).not.toBeInTheDocument()
  })
})
