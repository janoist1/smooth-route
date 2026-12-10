import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import ResearchModeBadge from './ResearchModeBadge'
import { RESEARCH_STORAGE_KEY } from '../storage'

afterEach(() => { cleanup(); window.localStorage.clear() })

describe('ResearchModeBadge', () => {
  it('is hidden without a code', () => {
    render(<ResearchModeBadge />)
    expect(screen.queryByText('Kutatási mód')).toBeNull()
  })

  it('shows the mode and leaving clears the stored code', () => {
    window.localStorage.setItem(RESEARCH_STORAGE_KEY, 'Z'.repeat(32))
    const onLeave = vi.fn()
    render(<ResearchModeBadge onLeave={onLeave} />)
    expect(screen.getByRole('status', { name: 'Kutatási mód aktív' })).toHaveTextContent('Kutatási mód')
    fireEvent.click(screen.getByRole('button', { name: 'Kilépés' }))
    expect(window.localStorage.getItem(RESEARCH_STORAGE_KEY)).toBeNull()
    expect(onLeave).toHaveBeenCalled()
  })
})
