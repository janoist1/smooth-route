import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { ViewerContext } from './viewerContext'
import type { Viewer } from './viewerContext'

vi.mock('./config', () => ({ authEnabled: true, CLERK_PUBLISHABLE_KEY: 'pk_test' }))

const { RequireAdmin } = await import('./RequireAdmin')
const gate = await import('./clerkGate')

afterEach(() => { cleanup(); gate.resetClerkGate() })

const USER: Viewer = { clerkId: 'user_x', email: null, role: 'user' }
const ADMIN: Viewer = { clerkId: 'user_a', email: null, role: 'admin' }

const view = (path: string, viewer: Viewer | null) => render(
  <ViewerContext.Provider value={{ viewer, isAdmin: viewer?.role === 'admin', loading: false }}>
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/" element={<div>Térkép</div>} />
        <Route path="/admin/kutatas" element={<RequireAdmin><div>Résztvevők</div></RequireAdmin>} />
        <Route path="/settings" element={<RequireAdmin><div>Beállítások</div></RequireAdmin>} />
      </Routes>
    </MemoryRouter>
  </ViewerContext.Provider>,
)

describe('admin area gating', () => {
  it('shows the sign-in prompt (and asks for Clerk) only in the admin area', () => {
    view('/admin/kutatas', null)
    expect(screen.getByRole('heading', { name: 'Admin belépés' })).toBeInTheDocument()
    expect(screen.queryByText('Résztvevők')).toBeNull()
  })

  it('tells a signed-in non-admin they are not an admin', () => {
    view('/admin/kutatas', USER)
    expect(screen.getByText(/nem admin/)).toBeInTheDocument()
    expect(screen.queryByText('Résztvevők')).toBeNull()
  })

  it('redirects non-admins away from admin pages outside /admin', () => {
    view('/settings', null)
    expect(screen.getByText('Térkép')).toBeInTheDocument()
  })

  it('lets an admin in', () => {
    view('/admin/kutatas', ADMIN)
    expect(screen.getByText('Résztvevők')).toBeInTheDocument()
  })
})

describe('clerk gate', () => {
  it('loads Clerk only for the admin area or a signed-in browser', () => {
    expect(gate.isAdminAreaPath('/admin')).toBe(true)
    expect(gate.isAdminAreaPath('/admin/kutatas')).toBe(true)
    expect(gate.isAdminAreaPath('/administrator')).toBe(false)
    expect(gate.isAdminAreaPath('/')).toBe(false)

    const wanted = () => {
      let value = false
      const Probe = () => { value = gate.useClerkWanted(); return null }
      render(<Probe />)
      cleanup()
      return value
    }
    gate.initClerkGate('__client_uat=0', '/')
    expect(wanted()).toBe(false)  // anonymous map visitor: no Clerk at all
    gate.initClerkGate('__client_uat=0', '/admin')
    expect(wanted()).toBe(true)
    gate.resetClerkGate()
    gate.initClerkGate('__client_uat=1765000000', '/')
    expect(wanted()).toBe(true)  // signed-in browser keeps its user button
  })
})
