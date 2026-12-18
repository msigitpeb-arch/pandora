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

import { clearCoreKvCache } from '../core/core-kv-store'
import { createTauriGitApi } from './git-api'
import { mapCoreAgentModels } from './runtime-agent-launch-settings'
import { createTauriRuntimeApi } from './runtime-api'

describe('Tauri Settings > Agents > Models', () => {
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

  it('serves agentSession.modelCatalog from top-level models when chat is null (terminal-only codex)', async () => {
    mockState.agentList = [
      {
        id: 'codex',
        name: 'Codex',
        effort_values: ['low', 'medium', 'high'],
        models: [
          { id: 'gpt-6.3-astra', name: 'GPT-6.3 Astra' },
          { id: 'gpt-6.2-astra', name: 'GPT-6.2 Astra' }
        ],
        model_efforts: {
          'gpt-6.3-astra': [
            { id: 'low', name: 'Low' },
            { id: 'xhigh', name: 'Extra High' }
          ]
        },
        chat: null
      }
    ]

    const runtime = createTauriRuntimeApi()
    const res = await runtime.call({
      method: 'agentSession.modelCatalog',
      params: { agent: 'codex' }
    })
    expect(res.ok).toBe(true)
    if (res.ok) {
      const result = res.result as {
        origin: string
        models?: Array<{
          id: string
          label: string
          defaultEffort?: string
          efforts: Array<{ value: string; label: string }>
        }>
      }
      expect(result.origin).toBe('probe')
      expect(result.models?.map((m) => m.id)).toEqual(['gpt-6.3-astra', 'gpt-6.2-astra'])
      expect(result.models?.[0]?.efforts).toEqual([
        { value: 'low', label: 'Low' },
        { value: 'xhigh', label: 'Extra High' }
      ])
      expect(result.models?.[1]?.efforts).toEqual([
        { value: 'low', label: 'low' },
        { value: 'medium', label: 'medium' },
        { value: 'high', label: 'high' }
      ])
    }
  })
})
