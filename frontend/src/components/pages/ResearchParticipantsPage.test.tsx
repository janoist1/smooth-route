import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { accessProblems } from 'modules/research'
import ResearchParticipantsPage from './ResearchParticipantsPage'

const CODE = 'Ab3_-xY'.repeat(5)
const state = vi.hoisted(() => ({
  participants: [] as Array<Record<string, unknown>>,
  health: [] as Array<Record<string, unknown>>,
  refetch: vi.fn(),
  create: vi.fn(),
  revoke: vi.fn(),
}))

vi.mock('../MainLayout', () => ({ default: ({ children }: { children: React.ReactNode }) => <>{children}</> }))
vi.mock('@apollo/client/react', () => ({
  useQuery: (doc: { definitions: Array<{ name?: { value: string } }> }) => (
    doc.definitions[0]?.name?.value === 'ResearchAccessHealth'
      ? { data: { researchAccessHealth: state.health }, refetch: state.refetch }
      : { data: { researchParticipants: state.participants }, loading: false, error: undefined,
          refetch: state.refetch }),
  useMutation: (doc: { definitions: Array<{ name?: { value: string } }> }) => {
    const name = doc.definitions[0]?.name?.value
    return [name === 'CreateResearchParticipant' ? state.create : state.revoke, { loading: false }]
  },
}))

beforeEach(() => {
  state.participants = [
    { id: 2, name: 'Kovács Anna', createdAt: '2026-12-10T10:00:00', lastSeenAt: null, revokedAt: null, active: true },
    { id: 1, name: 'Nagy Béla', createdAt: '2026-12-01T10:00:00', lastSeenAt: null, revokedAt: '2026-12-05T10:00:00', active: false },
  ]
  state.refetch.mockResolvedValue({})
  state.health = [
    { connection: 'web', host: 'ep-a', database: 'neondb', user: 'web_ro', branch: 't1', activeCodes: 1, error: null },
    { connection: 'admin', host: 'ep-a', database: 'neondb', user: 'research_admin', branch: 't1', activeCodes: 1, error: null },
  ]
  state.create.mockResolvedValue({ data: { createResearchParticipant: { code: CODE, participant: { id: 3, name: 'Szabó Cili' } } } })
  state.revoke.mockResolvedValue({ data: { revokeResearchParticipant: { id: 2, active: false } } })
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

it('lists participants with status and offers revoke only for active ones', () => {
  render(<ResearchParticipantsPage />)
  expect(screen.getByRole('heading', { name: /Kutatási résztvevők/ })).toBeInTheDocument()
  expect(screen.getByText('Kovács Anna')).toBeInTheDocument()
  expect(screen.getByText('Aktív')).toBeInTheDocument()
  expect(screen.getByText(/^Visszavonva/)).toBeInTheDocument()
  expect(screen.getAllByRole('button', { name: 'Visszavonás' })).toHaveLength(1)
})

it('creates an invite and shows the fragment link once with a copy button', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  render(<ResearchParticipantsPage />)
  const create = screen.getByRole('button', { name: 'Meghívó létrehozása' })
  expect(create).toBeDisabled()
  fireEvent.change(screen.getByLabelText('Név'), { target: { value: 'Szabó Cili' } })
  fireEvent.click(create)
  const link = await screen.findByLabelText('Meghívó link')
  expect(state.create).toHaveBeenCalledWith({ variables: { name: 'Szabó Cili' } })
  expect((link as HTMLInputElement).value).toBe(`${window.location.origin}/#kutatas=${CODE}`)
  fireEvent.click(screen.getByRole('button', { name: 'Másolás' }))
  await screen.findByRole('button', { name: 'Másolva' })
  expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/#kutatas=${CODE}`)
  fireEvent.click(screen.getByRole('button', { name: 'Kész, elküldtem' }))
  expect(screen.queryByLabelText('Meghívó link')).toBeNull()  // never shown again
})

it('revokes after confirmation and shows backend errors', async () => {
  vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
  render(<ResearchParticipantsPage />)
  const revoke = screen.getByRole('button', { name: 'Visszavonás' })
  fireEvent.click(revoke)
  expect(state.revoke).not.toHaveBeenCalled()
  fireEvent.click(revoke)
  await waitFor(() => expect(state.revoke).toHaveBeenCalledWith({ variables: { id: 2 } }))

  state.create.mockRejectedValueOnce(new Error('Too many participant changes'))
  fireEvent.change(screen.getByLabelText('Név'), { target: { value: 'X' } })
  fireEvent.click(screen.getByRole('button', { name: 'Meghívó létrehozása' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Too many participant changes')
})

it('says the code check is healthy when both connections see the same database', () => {
  render(<ResearchParticipantsPage />)
  expect(screen.getByText(/Kódellenőrzés rendben/)).toBeInTheDocument()
})

it('warns loudly when the code check reads another database or cannot read the table', () => {
  const web = { connection: 'web', host: 'ep-a', database: 'neondb', branch: 't1', activeCodes: 0, error: null }
  const admin = { connection: 'admin', host: 'ep-b', database: 'neondb', branch: 't2', activeCodes: 1, error: null }
  expect(accessProblems([web, admin])).toEqual(['A kódellenőrzés más adatbázist olvas, mint amit ez az oldal ír.'])
  expect(accessProblems([{ ...web, host: 'ep-b', branch: 't2' }, admin])[0]).toMatch(/0 aktív kódot lát/)
  expect(accessProblems([{ ...web, activeCodes: null, error: 'InsufficientPrivilege: permission denied for table research_access' }, admin]))
    .toEqual(['web: InsufficientPrivilege: permission denied for table research_access'])
  expect(accessProblems([{ ...web, activeCodes: 1, host: 'ep-b', branch: 't2' }, admin])).toEqual([])

  state.health = [web, admin]
  render(<ResearchParticipantsPage />)
  expect(screen.getByText('A kiadott kódok nem fognak működni.')).toBeInTheDocument()
})
