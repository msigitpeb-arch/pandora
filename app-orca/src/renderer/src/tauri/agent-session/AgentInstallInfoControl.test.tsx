// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mockState = vi.hoisted(() => ({
  coreCall: vi.fn(),
  invoke: vi.fn(),
  refreshRoster: vi.fn(async () => {})
}))

vi.mock('../core/core-client', () => ({
  isTauriRuntime: () => true,
  coreCall: mockState.coreCall,
  onCoreEvent: () => () => {}
}))

vi.mock('@tauri-apps/api/core', () => ({
  invoke: mockState.invoke
}))

vi.mock('./claude-chat-mode', () => ({
  refreshLocalStructuredAgentsRoster: mockState.refreshRoster
}))

import {
  clearAgentInstallInfoCache,
  mapAgentInstallInfoResponse,
  refreshAllAgentModels
} from '../api/agent-install-info'
import { AgentInstallInfoControl } from './AgentInstallInfoControl'

describe('AgentInstallInfoControl & agent-install-info', () => {
  beforeEach(() => {
    clearAgentInstallInfoCache()
    mockState.coreCall.mockReset()
    mockState.invoke.mockReset()
    mockState.refreshRoster.mockClear()
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('maps core agent.install_info response cleanly', () => {
    const mapped = mapAgentInstallInfoResponse([
      {
        id: 'codex',
        cli: {
          installed: true,
          version: 'codex 0.2.0',
          path: 'C:\\Codex\\codex.exe',
          bundled_app: 'Codex'
        },
        desktop_apps: [
          {
            name: 'Codex',
            installed: true,
            version: '26.1.2',
            path: 'C:\\Codex\\Codex.exe'
          },
          {
            name: 'ChatGPT',
            installed: false
          }
        ],
        models: {
          count: 4,
          synced_at_unix: 1700000000,
          source: 'cli'
        }
      }
    ])

    expect(mapped).toEqual([
      {
        id: 'codex',
        cli: {
          installed: true,
          version: 'codex 0.2.0',
          path: 'C:\\Codex\\codex.exe',
          bundledApp: 'Codex'
        },
        desktopApps: [
          {
            name: 'Codex',
            installed: true,
            version: '26.1.2',
            path: 'C:\\Codex\\Codex.exe'
          },
          {
            name: 'ChatGPT',
            installed: false,
            version: undefined,
            path: undefined
          }
        ],
        models: {
          count: 4,
          syncedAtUnix: 1700000000,
          source: 'cli'
        }
      }
    ])
  })

  it('renders Not synced yet when meta is absent and calls agent.refresh_models on Resync click', async () => {
    let synced = false
    mockState.coreCall.mockImplementation(async (method: string) => {
      if (method === 'agent.install_info') {
        return [
          {
            id: 'agy',
            cli: { installed: true, version: '1.4.12', path: 'C:\\agy.exe' },
            desktop_apps: [
              {
                name: 'Antigravity',
                installed: true,
                path: 'C:\\Programs\\Antigravity\\Antigravity.exe'
              }
            ],
            models: synced
              ? { count: 3, synced_at_unix: Math.floor(Date.now() / 1000), source: 'cli' }
              : { count: 1, source: 'builtin' }
          }
        ]
      }
      if (method === 'agent.refresh_models') {
        synced = true
        return { agents: [{ id: 'agy', ok: true, models_count: 3 }] }
      }
      return null
    })

    render(<AgentInstallInfoControl agentId="antigravity" />)

    await waitFor(() => {
      expect(screen.getByText(/Not synced yet \(builtin\)/)).toBeTruthy()
    })
    expect(screen.getByText('Open')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /Resync/i }))

    await waitFor(() => {
      expect(mockState.coreCall).toHaveBeenCalledWith('agent.refresh_models', { agent_id: 'agy' })
      expect(screen.getByText(/3 models/)).toBeTruthy()
    })
    expect(mockState.refreshRoster).toHaveBeenCalledTimes(1)
  })

  it('surfaces error via toast and warn when agent.refresh_models fails in refreshAllAgentModels', async () => {
    const toastErrorSpy = vi.spyOn(toast, 'error').mockImplementation(() => '')
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    mockState.coreCall.mockRejectedValueOnce(new Error('network timeout'))

    await refreshAllAgentModels()

    expect(mockState.coreCall).toHaveBeenCalledWith('agent.refresh_models', {})
    expect(toastErrorSpy).toHaveBeenCalledWith('Sync failed: network timeout')
    expect(warnSpy).toHaveBeenCalledTimes(1)
    expect(mockState.refreshRoster).not.toHaveBeenCalled()
  })
})
