import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { ViewerContext } from '../modules/auth/viewerContext'
import Routes from './Routes'

const loaded = vi.hoisted(() => vi.fn())
vi.mock('./HomePage', () => ({ default: () => <p>Térkép</p> }))
vi.mock('./pages/SurveyPage', () => {
  loaded()
  return { default: () => <h1>Útfelmérés</h1> }
})
afterEach(cleanup)

describe('survey lazy route protection', () => {
  it('loads the survey chunk only for an owner', async () => {
    const view = (isAdmin: boolean) => <MemoryRouter initialEntries={['/survey']}><ViewerContext.Provider value={{ viewer: null, isAdmin, loading: false }}><Routes /></ViewerContext.Provider></MemoryRouter>
    const denied = render(view(false))
    expect(await screen.findByText('Térkép')).toBeInTheDocument()
    expect(loaded).not.toHaveBeenCalled()
    denied.unmount()
    render(view(true))
    expect(await screen.findByRole('heading', { name: 'Útfelmérés' })).toBeInTheDocument()
    expect(loaded).toHaveBeenCalledOnce()
  })
})
