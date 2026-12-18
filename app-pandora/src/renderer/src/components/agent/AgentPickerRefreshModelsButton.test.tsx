// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { toast } from 'sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import * as coreClient from '@/tauri/core/core-client'
import * as agentInstallInfo from '@/tauri/api/agent-install-info'
import { AgentLaunchSetupPanel } from './AgentLaunchSetupPanel'
import { AgentPickerRefreshModelsButton } from './AgentPickerRefreshModelsButton'
import * as acquisition from './agent-launch-picker-acquisition'
import type {
  AgentPickerDraft,
  AgentPickerEntry
} from '../../../../shared/agent-launch/picker/agent-launch-picker'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  delete (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__
})

function setTauriRuntime(enabled: boolean): void {
  if (enabled) {
    Object.defineProperty(window, '__TAURI_INTERNALS__', { value: {}, configurable: true })
  } else {
    delete (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__
  }
}

const model = (id: string) => ({ id, label: id, isDefault: false, efforts: [] })
const makeEntry = (
  agent: AgentPickerEntry['agent'],
  overrides: Partial<AgentPickerEntry> = {}
): AgentPickerEntry => ({
  agent,
  label: agent,
  rows: [{ kind: 'cli', agent, chat: true }],
  surfaces: ['chat', 'terminal'],
  defaultSurface: 'chat',
  terminal: {},
  structured: {},
  catalog: { origin: 'probe', fetchedAt: 1, models: [model('gemini-4-neon'), model('gpt-oss')] },
  catalogRead: 'settled',
  ownerKey: 'refresh-keys',
  ...overrides
})
const ENTRY = makeEntry('antigravity', { label: 'Antigravity' })
const DRAFT: AgentPickerDraft = {
  agent: 'antigravity',
  surface: 'chat',
  choices: { model: 'gemini-4-neon' }
}

function renderRefreshButton(entry: AgentPickerEntry) {
  return render(
    <TooltipProvider>
      <AgentPickerRefreshModelsButton entry={entry} />
    </TooltipProvider>
  )
}

it('Enter on the focused Refresh button refreshes instead of using the highlighted current model', () => {
  const onUse = vi.fn()
  render(
    <TooltipProvider>
      <AgentLaunchSetupPanel
        entry={ENTRY}
        draft={DRAFT}
        getDraft={() => DRAFT}
        onDraftChange={() => {}}
        onUse={onUse}
      />
    </TooltipProvider>
  )
  expect(document.querySelector('[cmdk-item][data-selected="true"][data-current="true"]')).not.toBe(
    null
  )
  const refresh = screen.getByRole('button', { name: 'Refresh models' })
  refresh.focus()
  fireEvent.keyDown(refresh, { key: 'Enter' })
  expect(onUse).not.toHaveBeenCalled()
  // Refreshing: the button spins and waits for the listing.
  expect(refresh).toHaveProperty('disabled', true)
})

describe('AgentPickerRefreshModelsButton visibility and Tauri sync', () => {
  it('keeps non-Tauri visibility limited to antigravity', () => {
    setTauriRuntime(false)

    const { rerender } = renderRefreshButton(makeEntry('antigravity'))
    expect(screen.queryByRole('button', { name: 'Refresh models' })).not.toBeNull()

    rerender(
      <TooltipProvider>
        <AgentPickerRefreshModelsButton entry={makeEntry('claude')} />
      </TooltipProvider>
    )
    expect(screen.queryByRole('button', { name: 'Refresh models' })).toBeNull()

    rerender(
      <TooltipProvider>
        <AgentPickerRefreshModelsButton entry={makeEntry('opencode')} />
      </TooltipProvider>
    )
    expect(screen.queryByRole('button', { name: 'Refresh models' })).toBeNull()
  })

  it('shows for claude, opencode, and antigravity in Tauri and hides when unsupported or unowned', () => {
    setTauriRuntime(true)

    for (const agent of ['claude', 'opencode', 'antigravity'] as const) {
      const { unmount } = renderRefreshButton(makeEntry(agent))
      expect(screen.queryByRole('button', { name: 'Refresh models' })).not.toBeNull()
      unmount()
    }

    const unsupported = renderRefreshButton(makeEntry('claude', { catalogRead: 'unsupported' }))
    expect(screen.queryByRole('button', { name: 'Refresh models' })).toBeNull()
    unsupported.unmount()

    renderRefreshButton(makeEntry('claude', { ownerKey: undefined }))
    expect(screen.queryByRole('button', { name: 'Refresh models' })).toBeNull()
  })

  it('calls agent.refresh_models with mapped core agent_id then reloads picker catalog', async () => {
    setTauriRuntime(true)
    const coreCallSpy = vi.spyOn(coreClient, 'coreCall').mockResolvedValue(null)
    const reloadSpy = vi.spyOn(agentInstallInfo, 'reloadAgentInstallInfo').mockResolvedValue([])
    const retrySpy = vi.spyOn(acquisition, 'retryAgentPickerCatalog').mockImplementation(() => {})

    renderRefreshButton(makeEntry('antigravity'))
    fireEvent.click(screen.getByRole('button', { name: 'Refresh models' }))

    await waitFor(() => {
      expect(coreCallSpy).toHaveBeenCalledWith('agent.refresh_models', { agent_id: 'agy' })
      expect(retrySpy).toHaveBeenCalledWith('refresh-keys', 'antigravity', true)
    })
    expect(reloadSpy).toHaveBeenCalled()
  })

  it('shows toast with original string error message when sync fails', async () => {
    setTauriRuntime(true)
    vi.spyOn(coreClient, 'coreCall').mockRejectedValue('timeout memanggil agent.refresh_models')
    const retrySpy = vi.spyOn(acquisition, 'retryAgentPickerCatalog').mockImplementation(() => {})
    const toastSpy = vi.spyOn(toast, 'error').mockImplementation(() => '')

    renderRefreshButton(makeEntry('claude'))
    fireEvent.click(screen.getByRole('button', { name: 'Refresh models' }))

    await waitFor(() => {
      expect(toastSpy).toHaveBeenCalledWith('Sync failed: timeout memanggil agent.refresh_models')
    })
    expect(retrySpy).not.toHaveBeenCalled()
  })

  it('shows for terminal-only codex in Tauri, hides for gemini, and calls agent.refresh_models with codex', async () => {
    setTauriRuntime(true)
    const coreCallSpy = vi.spyOn(coreClient, 'coreCall').mockResolvedValue(null)
    const reloadSpy = vi.spyOn(agentInstallInfo, 'reloadAgentInstallInfo').mockResolvedValue([])
    const retrySpy = vi.spyOn(acquisition, 'retryAgentPickerCatalog').mockImplementation(() => {})

    const geminiView = renderRefreshButton(
      makeEntry('gemini', {
        rows: [{ kind: 'cli', agent: 'gemini', chat: false }],
        surfaces: ['terminal'],
        defaultSurface: 'terminal'
      })
    )
    expect(screen.queryByRole('button', { name: 'Refresh models' })).toBeNull()
    geminiView.unmount()

    renderRefreshButton(
      makeEntry('codex', {
        rows: [{ kind: 'cli', agent: 'codex', chat: false }],
        surfaces: ['terminal'],
        defaultSurface: 'terminal'
      })
    )
    const btn = screen.getByRole('button', { name: 'Refresh models' })
    fireEvent.click(btn)

    await waitFor(() => {
      expect(coreCallSpy).toHaveBeenCalledWith('agent.refresh_models', { agent_id: 'codex' })
      expect(retrySpy).toHaveBeenCalledWith('refresh-keys', 'codex', true)
    })
    expect(reloadSpy).toHaveBeenCalled()
  })
})
