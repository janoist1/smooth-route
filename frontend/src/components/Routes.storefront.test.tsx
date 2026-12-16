import type { ReactNode } from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Routes from './Routes'

vi.mock('modules/auth', () => ({
  RequireAdmin: ({ children }: { children: ReactNode }) => children,
  useViewer: () => ({ isAdmin: false }),
  UserMenu: () => null,
}))

vi.mock('modules/map', () => ({
  MapView: () => <div>Térkép betöltve</div>,
  MapLegend: () => null,
}))

vi.mock('./pages/AdminStatsPage', () => ({
  default: () => <h1>Admin statisztika</h1>,
}))

afterEach(() => {
  cleanup()
  window.localStorage.clear()
})

const renderRoute = (path = '/') => render(
  <MemoryRouter initialEntries={[path]}>
    <Routes />
  </MemoryRouter>,
)

const welcome = { name: 'Jó tudni, merre simább.' }

describe('Simaút storefront', () => {
  it('shows the welcome card on the first visit and remembers dismissal across visits', () => {
    const first = renderRoute()
    const card = screen.getByRole('region', welcome)
    const start = within(card).getByRole('button', { name: 'Vágjunk bele' })
    start.focus()
    expect(start).toHaveFocus()
    fireEvent.click(start)
    expect(screen.queryByRole('region', welcome)).not.toBeInTheDocument()

    first.unmount()
    renderRoute()
    expect(screen.queryByRole('region', welcome)).not.toBeInTheDocument()
  })

  it('closes the welcome card on Escape', () => {
    renderRoute()
    const card = screen.getByRole('region', welcome)
    fireEvent.keyDown(within(card).getByRole('button', { name: 'Vágjunk bele' }), { key: 'Escape' })
    expect(screen.queryByRole('region', welcome)).not.toBeInTheDocument()
  })

  it('lets visitors learn more from the welcome card and return to the map', async () => {
    renderRoute()
    const about = within(screen.getByRole('region', welcome)).getByRole('link', { name: 'Mi ez a térkép?' })
    expect(about).toHaveAttribute('href', '/rolunk')
    fireEvent.click(about)
    expect(await screen.findByRole('heading', { name: 'Rólunk' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('link', { name: 'Vissza a térképhez' }))
    expect(screen.getByText('Térkép betöltve')).toBeInTheDocument()
    expect(screen.queryByRole('region', welcome)).not.toBeInTheDocument()
  })

  it('provides a Rólunk link and a logo link in the floating nav', async () => {
    renderRoute()
    const nav = within(screen.getByRole('navigation', { name: 'Fő navigáció' }))
    expect(nav.getByRole('link', { name: 'Simaút – térkép' })).toHaveAttribute('href', '/')
    expect(nav.getByRole('link', { name: 'Térkép' })).toHaveAttribute('aria-current', 'page')
    const about = nav.getByRole('link', { name: 'Rólunk' })
    expect(about).toHaveAttribute('href', '/rolunk')
    fireEvent.click(about)
    expect(await screen.findByRole('link', { name: 'Rólunk' })).toHaveAttribute('aria-current', 'page')
  })

  it('renders the public About headings and scale on a direct visit', async () => {
    renderRoute('/rolunk')
    expect(await screen.findByRole('heading', { level: 1, name: 'Rólunk' })).toBeInTheDocument()
    for (const name of ['Hogyan működik?', 'Célunk', 'GYIK']) {
      expect(screen.getByRole('heading', { level: 2, name })).toBeInTheDocument()
    }
    const legend = within(screen.getByRole('list', { name: 'Útminőségi szintek' }))
    expect(legend.getAllByRole('listitem').map(chip => chip.textContent)).toEqual([
      'Kiváló', 'Jó', 'Közepes', 'Rossz', 'Nagyon rossz',
    ])
    expect(screen.queryByRole('region', welcome)).not.toBeInTheDocument()
  })

  it('renders the public 404 and lets the visitor return to the map', () => {
    renderRoute('/ismeretlen')
    expect(screen.getByRole('heading', { name: 'Ilyen oldal nincs.' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('link', { name: 'Vissza a térképhez' }))
    expect(screen.getByText('Térkép betöltve')).toBeInTheDocument()
  })

  it('does not show the welcome card on admin routes', async () => {
    renderRoute('/admin')
    expect(await screen.findByRole('heading', { name: 'Admin statisztika' })).toBeInTheDocument()
    expect(screen.queryByRole('region', welcome)).not.toBeInTheDocument()
  })
})
