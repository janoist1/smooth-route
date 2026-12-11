import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ResearchModeBadgeView } from './ResearchModeBadge'
import { badgeView } from '../badgeView'
import { RESEARCH_STORAGE_KEY } from '../storage'

afterEach(() => { cleanup(); window.localStorage.clear() })

const CODE = 'Z'.repeat(32)

describe('badgeView', () => {
  it('falls back to the stored code without an API answer', () => {
    expect(badgeView(undefined, true)).toBe('code')
    expect(badgeView(null, false)).toBe('none')
  })

  it('follows the API', () => {
    expect(badgeView({ active: true, source: 'code', codeRejected: false }, true)).toBe('code')
    expect(badgeView({ active: true, source: 'admin', codeRejected: false }, false)).toBe('admin')
    expect(badgeView({ active: true, source: 'admin', codeRejected: true }, true)).toBe('admin')
    expect(badgeView({ active: false, source: null, codeRejected: true }, true)).toBe('rejected')
    expect(badgeView({ active: false, source: null, codeRejected: false }, false)).toBe('none')
  })
})

describe('ResearchModeBadgeView', () => {
  it('is hidden without a code', () => {
    render(<ResearchModeBadgeView />)
    expect(screen.queryByText('Kutatási mód')).toBeNull()
  })

  it('shows the mode and leaving clears the stored code', () => {
    window.localStorage.setItem(RESEARCH_STORAGE_KEY, CODE)
    const onLeave = vi.fn()
    render(<ResearchModeBadgeView status={{ active: true, source: 'code', codeRejected: false }} onLeave={onLeave} />)
    expect(screen.getByRole('status', { name: 'Kutatási mód aktív' })).toHaveTextContent('Kutatási mód')
    fireEvent.click(screen.getByRole('button', { name: 'Kilépés' }))
    expect(window.localStorage.getItem(RESEARCH_STORAGE_KEY)).toBeNull()
    expect(onLeave).toHaveBeenCalled()
  })

  it('shows the admin badge without a leave button', () => {
    render(<ResearchModeBadgeView status={{ active: true, source: 'admin', codeRejected: false }} />)
    expect(screen.getByRole('status', { name: 'Kutatási mód aktív' })).toHaveTextContent('Kutatási mód · admin')
    expect(screen.queryByRole('button', { name: 'Kilépés' })).toBeNull()
  })

  it('drops a rejected code and says so', () => {
    window.localStorage.setItem(RESEARCH_STORAGE_KEY, CODE)
    render(<ResearchModeBadgeView status={{ active: false, source: null, codeRejected: true }} />)
    expect(screen.getByRole('status', { name: 'A kutatási kód érvénytelen' })).toBeInTheDocument()
    expect(window.localStorage.getItem(RESEARCH_STORAGE_KEY)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Bezárás' }))
    expect(screen.queryByRole('status')).toBeNull()
  })
})
