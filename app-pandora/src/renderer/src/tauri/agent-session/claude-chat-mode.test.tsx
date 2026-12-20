// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PreloadApi } from '../../../../preload/api-types'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import { setLocalRuntimeCapabilitiesForTests } from '@/runtime/hosts/capabilities/local-runtime-capabilities'
import { chatProviderAgents } from '@/runtime/native-chat/agent-catalogs/chat-provider-agents'
import {
  forgetHostStructuredAgents,
  readHostStructuredAgents
} from '@/runtime/native-chat/agent-catalogs/host-structured-agents'

const mockState = vi.hoisted(() => ({
  tauri: true,
  ack: true as boolean | undefined,
  codexAck: true as boolean | undefined,
  coreCall: vi.fn()
}))

vi.mock('../core/core-client', () => ({
  isTauriRuntime: () => mockState.tauri,
  coreCall: (...args: unknown[]) => mockState.coreCall(...args),
  onCoreEvent: () => () => {},
  onCoreReconnect: () => () => {}
}))

import { createTauriRuntimeApi } from '../api/runtime-api'
import { TAURI_AGENT_SESSION_CAPABILITIES } from './capabilities'
import {
  CLAUDE_STRUCTURED_ACK_SETTING_KEY,
  hasStructuredChatToggle,
  readStructuredChatAck,
  structuredAckSettingKey
} from './claude-chat-mode'
import { ClaudeChatModeControl } from './ClaudeChatModeControl'
import { handleAgentSessionAgents } from './roster'

function installMockCoreCall(): void {
  mockState.coreCall.mockImplementation(async (method: string, params?: Record<string, unknown>) => {
    if (method === 'agent.list') {
      return [
        {
          id: 'claude',
          name: 'Claude Code',
          installed: true,
          chat: {
            protocol: 'claude_stream',
            models: [{ id: 'sonnet', name: 'Sonnet' }],
            effort_values: [],
            ack_required: true,
            ...(mockState.ack === undefined ? {} : { ack: mockState.ack })
          }
        },
        {
          id: 'codex',
          name: 'Codex',
          installed: true,
          chat: {
            protocol: 'codex_app_server',
            models: [{ id: 'gpt-6.3-astra', name: 'GPT-6.3 Astra' }],
            effort_values: [],
            ack_required: true,
            ...(mockState.codexAck === undefined ? {} : { ack: mockState.codexAck })
          }
        },
        {
          id: 'agy',
          name: 'Antigravity',
          installed: true,
          chat: { protocol: 'acp', models: [], effort_values: [], ack_required: false, ack: false }
        }
      ]
    }
    if (method === 'setting.set') {
      if (params?.key === CLAUDE_STRUCTURED_ACK_SETTING_KEY) {
        mockState.ack = params.value === true
      } else if (params?.key === structuredAckSettingKey('codex')) {
        mockState.codexAck = params.value === true
      }
      return { ok: true }
    }
    return null
  })
}

function settingSetCalls() {
  return mockState.coreCall.mock.calls.filter(([method]) => method === 'setting.set')
}

describe('ClaudeChatModeControl', () => {
  beforeEach(() => {
    mockState.tauri = true
    mockState.ack = true
    mockState.codexAck = true
    mockState.coreCall.mockReset()
    installMockCoreCall()
    forgetHostStructuredAgents([LOCAL_EXECUTION_HOST_ID])
    setLocalRuntimeCapabilitiesForTests([...TAURI_AGENT_SESSION_CAPABILITIES])
    Object.assign(window, {
      api: { runtime: createTauriRuntimeApi() } satisfies Partial<PreloadApi>
    })
  })

  afterEach(() => {
    cleanup()
    setLocalRuntimeCapabilitiesForTests(null)
    forgetHostStructuredAgents([LOCAL_EXECUTION_HOST_ID])
  })

  it('defaults readStructuredChatAck to true unless chat.ack is explicitly false', async () => {
    mockState.ack = undefined
    await expect(readStructuredChatAck('claude')).resolves.toBe(true)

    mockState.ack = true
    await expect(readStructuredChatAck('claude')).resolves.toBe(true)

    mockState.ack = false
    await expect(readStructuredChatAck('claude')).resolves.toBe(false)

    mockState.coreCall.mockResolvedValueOnce([])
    await expect(readStructuredChatAck('codex')).resolves.toBe(true)
  })

  it('defaults switch to on when chat.ack is omitted and saves false on turn off without dialog', async () => {
    mockState.ack = undefined
    render(<ClaudeChatModeControl />)

    const toggle = screen.getByRole('switch', { name: 'Claude' })
    await waitFor(() => expect(mockState.coreCall).toHaveBeenCalledWith('agent.list', {}))
    expect(toggle.getAttribute('aria-checked')).toBe('true')

    fireEvent.click(toggle)

    expect(screen.queryByRole('dialog')).toBeNull()
    await waitFor(() =>
      expect(settingSetCalls()).toEqual([
        ['setting.set', { key: CLAUDE_STRUCTURED_ACK_SETTING_KEY, value: false }]
      ])
    )
    expect(toggle.getAttribute('aria-checked')).toBe('false')
  })

  it('turns on off -> on immediately with setting.set true and no dialog', async () => {
    mockState.ack = false
    render(<ClaudeChatModeControl />)

    const toggle = screen.getByRole('switch', { name: 'Claude' })
    await waitFor(() => expect(toggle.getAttribute('aria-checked')).toBe('false'))

    fireEvent.click(toggle)

    expect(screen.queryByRole('dialog')).toBeNull()
    await waitFor(() =>
      expect(settingSetCalls()).toEqual([
        ['setting.set', { key: CLAUDE_STRUCTURED_ACK_SETTING_KEY, value: true }]
      ])
    )
    expect(toggle.getAttribute('aria-checked')).toBe('true')
  })

  it('refreshes agentSession.agents and host structured roster to include claude after enabling', async () => {
    mockState.ack = false
    const beforeRpc = await handleAgentSessionAgents()
    expect(beforeRpc.ok).toBe(true)
    if (beforeRpc.ok) {
      expect(beforeRpc.result.agents.map((entry) => entry.agent)).toEqual(['codex', 'antigravity'])
    }

    render(<ClaudeChatModeControl />)
    const toggle = screen.getByRole('switch', { name: 'Claude' })
    await waitFor(() => expect(toggle.getAttribute('aria-checked')).toBe('false'))

    fireEvent.click(toggle)

    await waitFor(() => {
      const roster = readHostStructuredAgents(LOCAL_EXECUTION_HOST_ID, undefined)
      expect(roster?.map((entry) => entry.agent)).toContain('claude')
    })
    expect(chatProviderAgents(LOCAL_EXECUTION_HOST_ID, undefined)).toContain('claude')

    const afterRpc = await handleAgentSessionAgents()
    expect(afterRpc.ok).toBe(true)
    if (afterRpc.ok) {
      expect(afterRpc.result.agents.map((entry) => entry.agent)).toEqual([
        'claude',
        'codex',
        'antigravity'
      ])
    }
  })

  it('renders nothing outside Tauri runtime', () => {
    mockState.tauri = false
    const { container } = render(<ClaudeChatModeControl />)

    expect(container.innerHTML).toBe('')
    expect(screen.queryByRole('switch', { name: 'Claude' })).toBeNull()
    expect(mockState.coreCall).not.toHaveBeenCalled()
  })

  it('exposes structured chat toggle for claude and codex only', () => {
    expect(hasStructuredChatToggle('claude')).toBe(true)
    expect(hasStructuredChatToggle('codex')).toBe(true)
    expect(hasStructuredChatToggle('agy')).toBe(false)
    expect(hasStructuredChatToggle('gemini')).toBe(false)
  })

  it('saves agent.structured_ack.codex immediately on toggle without dialog', async () => {
    mockState.codexAck = false
    render(<ClaudeChatModeControl agentId="codex" />)

    const toggle = screen.getByRole('switch', { name: 'Codex' })
    await waitFor(() => expect(toggle.getAttribute('aria-checked')).toBe('false'))

    fireEvent.click(toggle)

    expect(screen.queryByRole('dialog')).toBeNull()
    await waitFor(() =>
      expect(settingSetCalls()).toEqual([
        ['setting.set', { key: 'agent.structured_ack.codex', value: true }]
      ])
    )
    expect(toggle.getAttribute('aria-checked')).toBe('true')
  })
})
