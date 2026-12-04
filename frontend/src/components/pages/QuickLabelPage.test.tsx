import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import QuickLabelPage from './QuickLabelPage'

vi.mock('modules/labeling', () => ({
  QuickLabelView: ({ segmentId, onBack }: { segmentId: string | null; onBack: () => void }) => (
    <button onClick={onBack}>{segmentId ?? 'general'}</button>
  ),
}))

afterEach(cleanup)

it.each([
  ['/training/quick?segment=57403752%3A2', '57403752:2', 'Térkép'],
  ['/training/quick', 'general', 'Címkézés'],
])('reads the queue scope and return destination from %s', (url, label, destination) => {
  render(<MemoryRouter initialEntries={[url]}><Routes>
    <Route path="/training/quick" element={<QuickLabelPage />} />
    <Route path="/" element={<div>Térkép</div>} />
    <Route path="/training" element={<div>Címkézés</div>} />
  </Routes></MemoryRouter>)
  fireEvent.click(screen.getByRole('button', { name: label }))
  expect(screen.getByText(destination)).toBeInTheDocument()
})
