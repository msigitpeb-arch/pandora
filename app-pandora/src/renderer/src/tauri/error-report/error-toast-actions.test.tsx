// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { toast, Toaster } from 'sonner'
import { installErrorToastActions } from './error-toast-actions'

const writeText = vi.fn(async (_text: string) => undefined)
let uninstall = (): void => undefined

beforeEach(() => {
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
  uninstall = installErrorToastActions()
})

afterEach(() => {
  uninstall()
  cleanup()
  vi.clearAllMocks()
})

it('copies the title and description shown in an error toast', async () => {
  render(<Toaster />)
  act(() => void toast.error('Save failed', { description: 'Disk is full' }))
  const copy = await screen.findByRole('button', { name: 'Copy error details' })
  await act(async () => void fireEvent.click(copy))
  expect(writeText.mock.calls[0]?.[0]).toContain('Save failed\nDisk is full')
  expect(screen.getByRole('button', { name: 'Copied' })).toBeTruthy()
})

it('keeps a cancel button the caller already set', async () => {
  render(<Toaster />)
  act(() => void toast.error('Choose', { cancel: { label: 'Later', onClick: () => undefined } }))
  expect(await screen.findByText('Later')).toBeTruthy()
})
