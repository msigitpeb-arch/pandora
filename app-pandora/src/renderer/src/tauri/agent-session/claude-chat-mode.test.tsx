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
  ack: false,
  codexAck: false,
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
            ack: mockState.ack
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
            ack: mockState.codexAck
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
    mockState.ack = false
    mockState.codexAck = false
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

  it('opens the risk dialog on off -> on without calling setting.set', async () => {
    render(<ClaudeChatModeControl />)

    const toggle = screen.getByRole('switch', { name: 'Chat mode' })
    await waitFor(() => expect(mockState.coreCall).toHaveBeenCalledWith('agent.list', {}))
    expect(toggle.getAttribute('aria-checked')).toBe('false')

    fireEvent.click(toggle)

    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Enable Claude chat mode?' })).toBeTruthy()
    expect(
      screen.getByText(/Pandora never reads, stores, or sends your Claude credentials\./)
    ).toBeTruthy()
    expect(
      screen.getByText(/put your account at risk of limits, suspension, or a ban\./)
    ).toBeTruthy()
    expect(
      screen.getByText(/Terminal mode stays available and is the safest option\./)
    ).toBeTruthy()
    expect(settingSetCalls()).toHaveLength(0)
  })

  it('disables Enable until the risk checkbox is checked, then writes ack true once', async () => {
    render(<ClaudeChatModeControl />)
    await waitFor(() => expect(mockState.coreCall).toHaveBeenCalledWith('agent.list', {}))

    fireEvent.click(screen.getByRole('switch', { name: 'Chat mode' }))

    const enableButton = screen.getByRole('button', {
      name: 'Enable chat mode'
    }) as HTMLButtonElement
    expect(enableButton.disabled).toBe(true)

    fireEvent.click(
      screen.getByRole('checkbox', { name: 'I understand the risk to my Claude account' })
    )
    expect(enableButton.disabled).toBe(false)

    fireEvent.click(enableButton)

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(settingSetCalls()).toEqual([
      ['setting.set', { key: CLAUDE_STRUCTURED_ACK_SETTING_KEY, value: true }]
    ])
    expect(screen.getByRole('switch', { name: 'Chat mode' }).getAttribute('aria-checked')).toBe(
      'true'
    )
  })

  it('closes on Cancel without calling setting.set', async () => {
    render(<ClaudeChatModeControl />)
    await waitFor(() => expect(mockState.coreCall).toHaveBeenCalledWith('agent.list', {}))

    fireEvent.click(screen.getByRole('switch', { name: 'Chat mode' }))
    expect(screen.getByRole('dialog')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(settingSetCalls()).toHaveLength(0)
    expect(screen.getByRole('switch', { name: 'Chat mode' }).getAttribute('aria-checked')).toBe(
      'false'
    )
  })

  it('turns off on -> off immediately with setting.set false and no dialog', async () => {
    mockState.ack = true
    render(<ClaudeChatModeControl />)

    const toggle = screen.getByRole('switch', { name: 'Chat mode' })
    await waitFor(() => expect(toggle.getAttribute('aria-checked')).toBe('true'))

    fireEvent.click(toggle)

    expect(screen.queryByRole('dialog')).toBeNull()
    await waitFor(() =>
      expect(settingSetCalls()).toEqual([
        ['setting.set', { key: CLAUDE_STRUCTURED_ACK_SETTING_KEY, value: false }]
      ])
    )
    expect(toggle.getAttribute('aria-checked')).toBe('false')
  })

  it('refreshes agentSession.agents and host structured roster to include claude after enabling', async () => {
    const beforeRpc = await handleAgentSessionAgents()
    expect(beforeRpc.ok).toBe(true)
    if (beforeRpc.ok) {
      expect(beforeRpc.result.agents.map((entry) => entry.agent)).toEqual(['antigravity'])
    }

    render(<ClaudeChatModeControl />)
    await waitFor(() => expect(mockState.coreCall).toHaveBeenCalledWith('agent.list', {}))

    fireEvent.click(screen.getByRole('switch', { name: 'Chat mode' }))
    fireEvent.click(
      screen.getByRole('checkbox', { name: 'I understand the risk to my Claude account' })
    )
    fireEvent.click(screen.getByRole('button', { name: 'Enable chat mode' }))

    await waitFor(() => {
      const roster = readHostStructuredAgents(LOCAL_EXECUTION_HOST_ID, undefined)
      expect(roster?.map((entry) => entry.agent)).toContain('claude')
    })
    expect(chatProviderAgents(LOCAL_EXECUTION_HOST_ID, undefined)).toContain('claude')

    const afterRpc = await handleAgentSessionAgents()
    expect(afterRpc.ok).toBe(true)
    if (afterRpc.ok) {
      expect(afterRpc.result.agents.map((entry) => entry.agent)).toEqual(['claude', 'antigravity'])
    }
  })

  it('renders nothing outside Tauri runtime', () => {
    mockState.tauri = false
    const { container } = render(<ClaudeChatModeControl />)

    expect(container.innerHTML).toBe('')
    expect(screen.queryByRole('switch', { name: 'Chat mode' })).toBeNull()
    expect(mockState.coreCall).not.toHaveBeenCalled()
  })

  it('exposes structured chat toggle for claude and codex only', () => {
    expect(hasStructuredChatToggle('claude')).toBe(true)
    expect(hasStructuredChatToggle('codex')).toBe(true)
    expect(hasStructuredChatToggle('agy')).toBe(false)
    expect(hasStructuredChatToggle('gemini')).toBe(false)
  })

  it('requires checkbox confirmation for codex and sets agent.structured_ack.codex', async () => {
    render(<ClaudeChatModeControl agentId="codex" />)

    const toggle = screen.getByRole('switch', { name: 'Chat mode' })
    await waitFor(() => expect(mockState.coreCall).toHaveBeenCalledWith('agent.list', {}))
    expect(toggle.getAttribute('aria-checked')).toBe('false')

    fireEvent.click(toggle)

    expect(screen.getByRole('heading', { name: 'Enable Codex chat mode?' })).toBeTruthy()
    expect(screen.getByText(/codex app-server \(marked experimental by OpenAI\)/)).toBeTruthy()
    expect(screen.getByText(/Pandora never reads, stores, or sends your Codex credentials\./)).toBeTruthy()
    expect(screen.getByText(/OpenAI's terms apply as in the Codex CLI\./)).toBeTruthy()
    expect(screen.getByText(/Terminal mode stays the safest default\./)).toBeTruthy()

    const enableButton = screen.getByRole('button', { name: 'Enable chat mode' }) as HTMLButtonElement
    expect(enableButton.disabled).toBe(true)

    fireEvent.click(screen.getByRole('checkbox', { name: 'I understand' }))
    expect(enableButton.disabled).toBe(false)

    fireEvent.click(enableButton)

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(settingSetCalls()).toEqual([
      ['setting.set', { key: 'agent.structured_ack.codex', value: true }]
    ])
    expect(toggle.getAttribute('aria-checked')).toBe('true')
  })
})
