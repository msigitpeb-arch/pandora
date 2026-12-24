// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

vi.mock('@/store/index', () => ({
  useAppStore: { getState: () => ({ activeView: 'workspace', activeWorktreeId: null }) }
}))

import { RecoverableRenderErrorBoundary } from './RecoverableRenderErrorBoundary'

const writeText = vi.fn(async (_text: string) => undefined)
const recordRendererError = vi.fn(async (_args: unknown) => ({ ok: true, report: null, deduped: false }))

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  Object.defineProperty(window, 'api', {
    configurable: true,
    value: { crashReports: { recordRendererError } }
  })
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function BrokenList(): never {
  throw new Error('row is undefined')
}

it('shows the error, copies its details and records it', async () => {
  render(
    <RecoverableRenderErrorBoundary boundaryId="sidebar.worktrees" surface="sidebar">
      <BrokenList />
    </RecoverableRenderErrorBoundary>
  )
  expect(screen.getByText('row is undefined')).toBeTruthy()

  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Copy error details' }))
  })
  const copied = writeText.mock.calls[0]?.[0] ?? ''
  expect(copied).toContain('sidebar.worktrees')
  expect(copied).toContain('row is undefined')
  expect(copied).toContain('BrokenList')

  await vi.waitFor(() =>
    expect(recordRendererError).toHaveBeenCalledWith(
      expect.objectContaining({ boundaryId: 'sidebar.worktrees', errorMessage: 'row is undefined' })
    )
  )
})
