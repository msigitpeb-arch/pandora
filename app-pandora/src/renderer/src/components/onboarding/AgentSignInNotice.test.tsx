// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AgentSignInNotice } from './AgentSignInNotice'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('AgentSignInNotice', () => {
  it('renders the sign-in command and copy button for claude', async () => {
    const writeClipboardText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(window, 'api', {
      configurable: true,
      value: { ui: { writeClipboardText } }
    })

    render(<AgentSignInNotice agentId="claude" agentLabel="Claude" />)

    expect(screen.getByText(/Sign in to Claude yourself/)).toBeTruthy()
    expect(screen.getByText('claude', { selector: 'code' })).toBeTruthy()
    expect(screen.getByText(/Pandora never signs in for you/)).toBeTruthy()

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy' }))
    })

    expect(writeClipboardText).toHaveBeenCalledWith('claude')
    expect(screen.getByRole('button', { name: 'Copied' })).toBeTruthy()
  })

  it('renders generic sign-in text when the agent has no mapped command', () => {
    render(<AgentSignInNotice agentId="grok" agentLabel="Grok" />)

    expect(screen.getByText(/Sign in to Grok in its own CLI before you start\./)).toBeTruthy()
    expect(screen.getByText(/Pandora never signs in for you\./)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Copy' })).toBeNull()
  })
})
