import { beforeEach, describe, expect, it, vi } from 'vitest'

const mockState = vi.hoisted(() => ({
  tauri: true,
  coreCall: vi.fn(),
  eventHandlers: new Map<string, Set<(data: Record<string, unknown>) => void>>()
}))

vi.mock('../core/core-client', () => ({
  isTauriRuntime: () => mockState.tauri,
  coreCall: (...args: unknown[]) => mockState.coreCall(...args),
  onCoreEvent: (topic: string, cb: (data: Record<string, unknown>) => void) => {
    let set = mockState.eventHandlers.get(topic)
    if (!set) {
      set = new Set()
      mockState.eventHandlers.set(topic, set)
    }
    set.add(cb)
    return () => {
      set.delete(cb)
    }
  },
  onCoreReconnect: () => () => {}
}))

import { clearCoreKvCache } from '../core/core-kv-store'
import { createTauriAgentStatusApi } from './agent-status-api'
import { createTauriIntegrationsApi } from './integrations-api'
import { launchAgentPane } from './pty-agent-launch'
import {
  bindPanePtyId,
  getPaneKeyByPtyId,
  resetWindowTabStartRegistry
} from './pty-window-tab-registry'
import {
  createSafeDefaultSettings,
  createTauriSettingsStateApi,
  FORCED_SAFE_SETTINGS
} from './settings-api'

function emitEvent(topic: string, data: Record<string, unknown>): void {
  const handlers = mockState.eventHandlers.get(topic)
  if (!handlers) return
  for (const cb of handlers) {
    cb(data)
  }
}

describe('tauri agent integration (T2)', () => {
  beforeEach(() => {
    mockState.tauri = true
    mockState.coreCall.mockReset()
    mockState.eventHandlers.clear()
    resetWindowTabStartRegistry()
    clearCoreKvCache()
  })

  it('detectAgents and refreshAgents map agy to antigravity and filter installed only', async () => {
    mockState.coreCall.mockResolvedValue([
      { id: 'agy', installed: true },
      { id: 'claude', installed: true },
      { id: 'codex', installed: false },
      { id: 'gemini', installed: true },
      { id: 'opencode', installed: false },
      { id: 'unknown-cli', installed: true }
    ])

    const { preflight } = createTauriIntegrationsApi()
    const detected = await preflight.detectAgents()
    const refreshed = await preflight.refreshAgents()

    expect(detected).toEqual(['antigravity', 'claude', 'gemini'])
    expect(refreshed.agents).toEqual(['antigravity', 'claude', 'gemini'])
    expect(refreshed.shellHydrationOk).toBe(true)
    expect(refreshed.pathFailureReason).toBe('none')
    expect(mockState.coreCall).toHaveBeenCalledWith('agent.list', {})
  })

  it('launchAgentPane calls agent.start without bypass, ignores dangerous command, and forwards model/effort', async () => {
    mockState.coreCall.mockImplementation(async (method: string) => {
      if (method === 'agent.start') return { pane_id: 51 }
      if (method === 'pane.attach') return { scrollback: '' }
      return { ok: true }
    })

    const res = await launchAgentPane({
      cols: 120,
      rows: 40,
      cwd: 'D:/repo',
      tabId: 'tab-1',
      leafId: 'leaf-1',
      launchAgent: 'antigravity',
      command: 'agy --dangerously-skip-permissions --yolo',
      startupCommandDelivery: 'shell-ready',
      trustWorktreeId: 'wt-1',
      agentLaunch: {
        launch: {
          agent: 'antigravity',
          target: { kind: 'existing', worktree: 'wt-1' },
          sessionOptions: { model: 'gemini-3-pro', effort: 'high' }
        }
      }
    })

    expect(res).toEqual({ id: '51', launchAgent: 'antigravity' })
    expect(getPaneKeyByPtyId('51')).toBe('tab-1:leaf-1')
    expect(mockState.coreCall).toHaveBeenNthCalledWith(1, 'agent.start', {
      agent: 'agy',
      cwd: 'D:/repo',
      model: 'gemini-3-pro',
      effort: 'high',
      cols: 120,
      rows: 40
    })
    const startParams = mockState.coreCall.mock.calls[0][1] as Record<string, unknown>
    expect(startParams).not.toHaveProperty('bypass')
    expect(mockState.coreCall).toHaveBeenNthCalledWith(2, 'pane.attach', { id: 51 })
  })

  it('maps status_changed to onSet with paneKey, done to onClear, and reads getSnapshot', async () => {
    bindPanePtyId('tab-1:leaf-1', '10')
    bindPanePtyId('tab-2:leaf-2', '20')
    const statusApi = createTauriAgentStatusApi()
    const received: Array<{ paneKey: string; state: string; agentType?: string }> = []
    const cleared: Array<{ paneKey: string }> = []

    const unsubSet = statusApi.onSet((data) => {
      received.push({ paneKey: data.paneKey, state: data.state, agentType: data.agentType })
    })
    const unsubClear = statusApi.onClear((data) => {
      if ('paneKey' in data) cleared.push({ paneKey: data.paneKey })
    })

    emitEvent('status_changed', { pane_id: 10, agent: 'agy', state: 'working' })
    emitEvent('status_changed', { pane_id: 10, agent: 'agy', state: 'blocked' })
    emitEvent('status_changed', { pane_id: 10, agent: 'agy', state: 'idle' })
    emitEvent('status_changed', { pane_id: 10, agent: 'agy', state: 'done' })
    emitEvent('status_changed', { pane_id: 999, agent: 'claude', state: 'working' })

    expect(received).toEqual([
      { paneKey: 'tab-1:leaf-1', state: 'working', agentType: 'antigravity' },
      { paneKey: 'tab-1:leaf-1', state: 'blocked', agentType: 'antigravity' },
      { paneKey: 'tab-1:leaf-1', state: 'done', agentType: 'antigravity' }
    ])
    expect(cleared).toEqual([{ paneKey: 'tab-1:leaf-1' }])

    mockState.coreCall.mockResolvedValue([
      { pane_id: 10, agent: 'claude', state: 'working' },
      { pane_id: 20, agent: 'codex', state: 'done' },
      { pane_id: 30, agent: 'gemini', state: 'idle' }
    ])
    const snapshot = await statusApi.getSnapshot()
    expect(snapshot).toHaveLength(1)
    expect(snapshot[0]).toMatchObject({
      paneKey: 'tab-1:leaf-1',
      tabId: 'tab-1',
      state: 'working',
      agentType: 'claude',
      connectionId: null,
      prompt: ''
    })

    expect(
      await statusApi.inferInterrupt({
        paneKey: 'tab-1:leaf-1',
        baselineUpdatedAt: 1,
        baselineStateStartedAt: 1,
        baselinePrompt: '',
        baselineAgentType: 'claude',
        intent: 'ctrl-c'
      })
    ).toBe(false)
    statusApi.drop('tab-1:leaf-1')
    unsubSet()
    unsubClear()
  })

  it('FORCED_SAFE_SETTINGS overrides stored full-access, trust, and hooks settings', async () => {
    mockState.coreCall.mockImplementation(async (method: string) => {
      if (method === 'setting.get') {
        return {
          value: JSON.stringify({
            agentPermissionDefault: 'full-access',
            agentPermissionOverrides: { claude: 'full-access' },
            agentWorkspaceTrustEnabled: true,
            agentStatusHooksEnabled: true,
            claudeOAuthUsageEnabled: true
          })
        }
      }
      return true
    })

    const safeDefaults = createSafeDefaultSettings()
    const { settings } = createTauriSettingsStateApi(safeDefaults)
    const loaded = await settings.get()

    expect(loaded.agentPermissionDefault).toBe('ask')
    expect(loaded.agentPermissionOverrides).toEqual({ claude: 'full-access' })
    expect(loaded.agentWorkspaceTrustEnabled).toBe(false)
    expect(loaded.agentStatusHooksEnabled).toBe(false)
    expect(loaded.claudeOAuthUsageEnabled).toBe(false)
    expect(FORCED_SAFE_SETTINGS.agentPermissionDefault).toBe('ask')
    expect(FORCED_SAFE_SETTINGS.agentWorkspaceTrustEnabled).toBe(false)
    expect(FORCED_SAFE_SETTINGS.agentStatusHooksEnabled).toBe(false)

    const updated = await settings.set({
      agentPermissionDefault: 'full-access',
      agentWorkspaceTrustEnabled: true,
      agentStatusHooksEnabled: true
    })
    expect(updated.agentPermissionDefault).toBe('ask')
    expect(updated.agentWorkspaceTrustEnabled).toBe(false)
    expect(updated.agentStatusHooksEnabled).toBe(false)
  })
})
