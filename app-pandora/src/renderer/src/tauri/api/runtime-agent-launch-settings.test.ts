import { beforeEach, describe, expect, it, vi } from 'vitest'

const mockState = vi.hoisted(() => ({
  kv: new Map<string, unknown>(),
  agentList: [] as unknown[],
  coreCall: vi.fn()
}))

vi.mock('../core/core-client', () => ({
  isTauriRuntime: () => true,
  coreCall: mockState.coreCall,
  onCoreEvent: () => () => {}
}))

import type { AgentLaunchSettingsMutation } from '../../../../shared/agent-launch/choices/agent-launch-settings'
import { clearCoreKvCache, CORE_KV_KEYS } from '../core/core-kv-store'
import { detectHostPlatform } from '../host-platform'
import { createTauriGitApi } from './git-api'
import { launchAgentPane } from './pty-agent-launch'
import { createTauriRuntimeApi } from './runtime-api'
import { createSafeDefaultSettings, createTauriSettingsStateApi } from './settings-api'
import { mapCoreAgentModels } from './runtime-agent-launch-settings'
import { syncCoreAgentSettings } from './tauri-agent-core-sync'

describe('Tauri Settings > Agents (T2)', () => {
  beforeEach(() => {
    clearCoreKvCache()
    mockState.kv.clear()
    mockState.agentList = []
    mockState.coreCall.mockReset()
    mockState.coreCall.mockImplementation(async (method: string, params?: Record<string, unknown>) => {
      if (method === 'setting.get') {
        const key = String(params?.key ?? '')
        return mockState.kv.has(key) ? { value: mockState.kv.get(key) } : null
      }
      if (method === 'setting.set') {
        const key = String(params?.key ?? '')
        mockState.kv.set(key, params?.value)
        return true
      }
      if (method === 'agent.list') {
        return mockState.agentList
      }
      return null
    })
  })

  it('handles settings.getAgentLaunch and settings.mutateAgentLaunch and fires listeners', async () => {
    const safeDefaults = createSafeDefaultSettings()
    const { settings } = createTauriSettingsStateApi(safeDefaults)
    const runtime = createTauriRuntimeApi({ settings })
    const onChanged = vi.fn()
    const unsub = settings.onChanged(onChanged)

    const initial = await runtime.call({ method: 'settings.getAgentLaunch', params: {} })
    expect(initial.ok).toBe(true)

    const mutation = {
      type: 'launch-choices',
      agent: 'claude',
      patch: { model: 'sonnet', options: { effort: 'high' } }
    } satisfies AgentLaunchSettingsMutation
    const mutated = await runtime.call({
      method: 'settings.mutateAgentLaunch',
      params: mutation
    })
    expect(mutated.ok).toBe(true)
    if (mutated.ok) {
      const result = mutated.result as {
        settings: {
          agentChoices?: {
            defaults: Record<string, { model?: string; options?: Record<string, string> }>
          }
        }
      }
      expect(result.settings.agentChoices?.defaults.claude?.model).toBe('sonnet')
      expect(result.settings.agentChoices?.defaults.claude?.options?.effort).toBe('high')
    }

    const storedRaw = mockState.kv.get(CORE_KV_KEYS.SETTINGS) as string
    expect(JSON.parse(storedRaw).agentLaunchChoices.claude).toMatchObject({
      model: 'sonnet',
      options: { effort: 'high' }
    })
    expect(onChanged).toHaveBeenCalledTimes(1)
    unsub()
  })

  it('persists per-agent full-access with default ask and syncs agent.bypass.<id>', async () => {
    const { settings } = createTauriSettingsStateApi(createSafeDefaultSettings())

    const fullAccess = await settings.set({
      agentPermissionDefault: 'full-access',
      agentPermissionOverrides: { claude: 'full-access' }
    })
    expect(fullAccess.agentPermissionDefault).toBe('ask')
    expect(fullAccess.agentPermissionOverrides?.claude).toBe('full-access')
    expect(mockState.kv.get('agent.bypass.claude')).toBe(true)

    const backToAsk = await settings.set({
      agentPermissionOverrides: { claude: 'ask' }
    })
    expect(backToAsk.agentPermissionOverrides?.claude).toBe('ask')
    expect(mockState.kv.get('agent.bypass.claude')).toBe(false)
  })

  it('syncs agent.args.<id> and agent.env.<id> and lifts bypass flags out of user arguments', async () => {
    const { settings } = createTauriSettingsStateApi(createSafeDefaultSettings())
    const runtime = createTauriRuntimeApi({ settings })

    await settings.set({
      agentDefaultArgs: { codex: '--profile "fast mode" --flag' },
      agentDefaultEnv: { codex: { OPENAI_BASE_URL: 'https://example.invalid', EMPTY_VAL: '' } }
    })
    expect(mockState.kv.get('agent.args.codex')).toEqual(['--profile', 'fast mode', '--flag'])
    expect(mockState.kv.get('agent.env.codex')).toEqual({
      OPENAI_BASE_URL: 'https://example.invalid',
      EMPTY_VAL: ''
    })

    const liftMutation = {
      type: 'user-arguments',
      agent: 'claude',
      value: '--verbose --dangerously-skip-permissions'
    } satisfies AgentLaunchSettingsMutation
    const lifted = await runtime.call({
      method: 'settings.mutateAgentLaunch',
      params: liftMutation
    })
    expect(lifted.ok).toBe(true)
    expect(mockState.kv.get('agent.bypass.claude')).toBe(true)
    expect(mockState.kv.get('agent.args.claude')).toEqual(['--verbose'])
  })

  it('serves agentSession.modelCatalog and git.discoverCommitMessageModels from core agent.list', async () => {
    mockState.agentList = [
      {
        id: 'agy',
        name: 'Antigravity',
        effort_values: ['low', 'medium', 'high'],
        chat: {
          protocol: 'acp',
          models: [
            { id: 'gemini-3-pro', name: 'Gemini 3 Pro' },
            { id: 'claude-sonnet-4-6', name: 'Claude Sonnet 4.6' }
          ],
          effort_values: [
            { id: 'low', name: 'Low' },
            { id: 'medium', name: 'Medium' },
            { id: 'high', name: 'High' }
          ]
        }
      },
      {
        id: 'opencode',
        name: 'OpenCode',
        effort_values: [],
        chat: null
      }
    ]

    const runtime = createTauriRuntimeApi()
    const agyRes = await runtime.call({
      method: 'agentSession.modelCatalog',
      params: { agent: 'antigravity' }
    })
    expect(agyRes.ok).toBe(true)
    if (agyRes.ok) {
      const result = agyRes.result as {
        origin: string
        models?: Array<{ id: string; label: string; efforts: Array<{ value: string }> }>
      }
      expect(result.origin).toBe('probe')
      expect(result.models?.map((m) => m.id)).toEqual(['gemini-3-pro', 'claude-sonnet-4-6'])
      expect(result.models?.[0]?.efforts.map((e) => e.value)).toEqual(['low', 'medium', 'high'])
    }

    const emptyRes = await runtime.call({
      method: 'agentSession.modelCatalog',
      params: { agent: 'opencode' }
    })
    expect(emptyRes.ok).toBe(true)
    if (emptyRes.ok) {
      expect(emptyRes.result).toEqual({ origin: 'unknown' })
    }

    const git = createTauriGitApi()
    const cliModels = await git.discoverCommitMessageModels({ agentId: 'antigravity' })
    expect(cliModels.success).toBe(true)
    if (cliModels.success) {
      expect(cliModels.catalogOrigin).toBe('probe')
      expect(cliModels.models.map((m) => m.id)).toEqual(['gemini-3-pro', 'claude-sonnet-4-6'])
    }

    const cliUnsupported = await git.discoverCommitMessageModels({ agentId: 'opencode' })
    expect(cliUnsupported).toEqual({
      success: false,
      error: 'structured_agent_session_unsupported'
    })
  })

  it('never sends bypass from pty-agent-launch even when agent is full-access', async () => {
    const { settings } = createTauriSettingsStateApi(createSafeDefaultSettings())
    await settings.set({
      agentPermissionOverrides: { claude: 'full-access' }
    })

    mockState.coreCall.mockClear()
    mockState.coreCall.mockImplementation(async (method: string) => {
      if (method === 'agent.start') {
        return { pane_id: 77, resumed: false }
      }
      return null
    })

    const res = await launchAgentPane({
      launchAgent: 'claude',
      cwd: 'D:\\repo',
      command: 'claude --model sonnet --effort high --dangerously-skip-permissions',
      cols: 120,
      rows: 40
    })

    expect(res.id).toBeTruthy()
    const startCall = mockState.coreCall.mock.calls.find(([m]) => m === 'agent.start')
    expect(startCall).toBeDefined()
    expect(startCall?.[1]).toMatchObject({
      agent: 'claude',
      cwd: 'D:\\repo',
      cols: 120,
      rows: 40
    })
    expect('bypass' in (startCall?.[1] as Record<string, unknown>)).toBe(false)
  })

  it('syncCoreAgentSettings works when process is undefined and syncs agent.bypass.agy', async () => {
    const base = createSafeDefaultSettings()
    const withFullAccess = {
      ...base,
      agentPermissionOverrides: { antigravity: 'full-access' as const }
    }
    const withAsk = { ...base, agentPermissionOverrides: { antigravity: 'ask' as const } }

    try {
      vi.stubGlobal('process', undefined)
      vi.stubGlobal('navigator', { platform: 'MacIntel', userAgent: 'Mozilla/5.0' })
      expect(detectHostPlatform()).toBe('darwin')

      vi.stubGlobal('navigator', { platform: 'Win32', userAgent: 'Mozilla/5.0' })
      expect(detectHostPlatform()).toBe('win32')

      await syncCoreAgentSettings(base, withFullAccess, {
        agentPermissionOverrides: { antigravity: 'full-access' }
      })
      expect(mockState.coreCall).toHaveBeenCalledWith('setting.set', {
        key: 'agent.bypass.agy',
        value: true
      })

      mockState.coreCall.mockClear()
      await syncCoreAgentSettings(withFullAccess, withAsk, {
        agentPermissionOverrides: { antigravity: 'ask' }
      })
      expect(mockState.coreCall).toHaveBeenCalledWith('setting.set', {
        key: 'agent.bypass.agy',
        value: false
      })
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('reconciles agent.bypass.agy once on first settings.get() when core is out of sync', async () => {
    mockState.kv.set(
      CORE_KV_KEYS.SETTINGS,
      JSON.stringify({ agentPermissionOverrides: { antigravity: 'full-access' } })
    )
    const { settings } = createTauriSettingsStateApi(createSafeDefaultSettings())

    const loaded = await settings.get()
    expect(loaded.agentPermissionOverrides?.antigravity).toBe('full-access')

    await vi.waitFor(() => {
      expect(mockState.kv.get('agent.bypass.agy')).toBe(true)
    })

    mockState.coreCall.mockClear()
    await settings.get()
    await Promise.resolve()
    expect(mockState.coreCall).not.toHaveBeenCalledWith('setting.set', expect.anything())
  })

  it('does not block settings.get() and logs console.warn when startup reconciliation fails', async () => {
    mockState.kv.set(
      CORE_KV_KEYS.SETTINGS,
      JSON.stringify({ agentPermissionOverrides: { antigravity: 'full-access' } })
    )
    const pendingRejects: Array<(err: Error) => void> = []
    mockState.coreCall.mockImplementation(async (method: string, params?: Record<string, unknown>) => {
      if (method === 'setting.get') {
        const key = String(params?.key ?? '')
        return mockState.kv.has(key) ? { value: mockState.kv.get(key) } : null
      }
      if (method === 'setting.set') {
        return new Promise((_, reject) => {
          pendingRejects.push(reject)
        })
      }
      return null
    })

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const { settings } = createTauriSettingsStateApi(createSafeDefaultSettings())
      const loaded = await settings.get()
      expect(loaded.agentPermissionOverrides?.antigravity).toBe('full-access')
      expect(pendingRejects.length).toBeGreaterThan(0)

      for (const reject of pendingRejects) {
        reject(new Error('core write failed'))
      }
      await vi.waitFor(() => {
        expect(warnSpy).toHaveBeenCalledTimes(1)
      })
    } finally {
      warnSpy.mockRestore()
    }
  })

  it('mapCoreAgentModels prefers per-model model_efforts and falls back to global efforts', () => {
    const mapped = mapCoreAgentModels({
      id: 'codex',
      name: 'Codex',
      effort_values: ['low', 'medium'],
      chat: {
        protocol: 'acp',
        models: [
          { id: 'gpt-5-codex', name: 'GPT-5 Codex' },
          { id: 'o4-mini', name: 'o4-mini' }
        ],
        effort_values: [
          { id: 'low', name: 'Low' },
          { id: 'medium', name: 'Medium' }
        ],
        model_efforts: {
          'gpt-5-codex': [
            { id: 'minimal', name: 'Minimal' },
            { id: 'high', name: 'High' }
          ]
        }
      }
    })
    expect(mapped[0]?.efforts).toEqual([
      { value: 'minimal', label: 'Minimal' },
      { value: 'high', label: 'High' }
    ])
    expect(mapped[0]?.defaultEffort).toBe('minimal')
    expect(mapped[1]?.efforts).toEqual([
      { value: 'low', label: 'Low' },
      { value: 'medium', label: 'Medium' }
    ])
    expect(mapped[1]?.defaultEffort).toBe('medium')
  })

  it('mapCoreAgentModels skips unavailable models for isDefault and forwards unavailableReason', () => {
    const mapped = mapCoreAgentModels({
      id: 'claude',
      name: 'Claude',
      chat: {
        protocol: 'acp',
        models: [
          {
            id: 'opus-5-5',
            name: 'Opus 5.5',
            unavailable: 'Update to 2.1.280+ to use Opus 5.5'
          },
          { id: 'sonnet-5', name: 'Sonnet 5' }
        ]
      }
    })
    expect(mapped[0]).toMatchObject({
      id: 'opus-5-5',
      isDefault: false,
      unavailableReason: 'Update to 2.1.280+ to use Opus 5.5'
    })
    expect(mapped[1]).toMatchObject({
      id: 'sonnet-5',
      isDefault: true
    })
    expect(mapped[1]?.unavailableReason).toBeUndefined()
  })
})
