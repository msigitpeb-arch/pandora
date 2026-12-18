import { beforeEach, describe, expect, it, vi } from 'vitest'

type EventCb = (data: Record<string, unknown>) => void

const mockState = vi.hoisted(() => ({
  coreCall: vi.fn(),
  eventListeners: new Map<string, Set<EventCb>>(),
  reconnectListeners: new Set<() => void>()
}))

vi.mock('../core/core-client', () => ({
  isTauriRuntime: () => true,
  coreCall: (...args: unknown[]) => mockState.coreCall(...args),
  onCoreEvent: (topic: string, cb: EventCb) => {
    let set = mockState.eventListeners.get(topic)
    if (!set) {
      set = new Set()
      mockState.eventListeners.set(topic, set)
    }
    set.add(cb)
    return () => {
      set?.delete(cb)
    }
  },
  onCoreReconnect: (cb: () => void) => {
    mockState.reconnectListeners.add(cb)
    return () => {
      mockState.reconnectListeners.delete(cb)
    }
  }
}))

import { STRUCTURED_AGENT_SESSION_RUNTIME_CAPABILITY } from '../../../../shared/agent-session/capabilities/agent-session-runtime-capabilities'
import { STRUCTURED_AGENT_SESSION_REGISTERED_AGENTS_RUNTIME_CAPABILITY } from '../../../../shared/agent-session/capabilities/structured-agent-session-surface-capabilities'
import { resolveStructuredNativeChatSupport } from '../../../../shared/agent-launch/choices/structured-native-chat-launch-route'
import { createTauriRuntimeApi } from '../api/runtime-api'
import { resetAgentSessionRegistryForTests } from './session-registry'

const WORKTREE_PATH = 'D:/wt/or1-chat'
const WORKTREE_SELECTOR = `id:1::${WORKTREE_PATH}`

const SAMPLE_AGENTS = [
  {
    id: 'agy',
    name: 'Antigravity',
    installed: true,
    chat: { protocol: 'acp', models: [], effort_values: [], ack_required: false, ack: false }
  },
  {
    id: 'opencode',
    name: 'OpenCode',
    installed: true,
    chat: { protocol: 'acp', models: [], effort_values: [], ack_required: false, ack: false }
  },
  {
    id: 'claude',
    name: 'Claude Code',
    installed: true,
    chat: { protocol: 'claude_stream', models: [], effort_values: [], ack_required: true, ack: false }
  },
  {
    id: 'codex',
    name: 'Codex',
    installed: true,
    chat: null
  }
]

describe('Tauri agent-session roster and capabilities', () => {
  beforeEach(() => {
    mockState.coreCall.mockReset()
    mockState.eventListeners.clear()
    mockState.reconnectListeners.clear()
    resetAgentSessionRegistryForTests()
  })

  it('advertises structured and registered-agents capabilities in runtime.getStatus', async () => {
    const runtime = createTauriRuntimeApi()
    const status = await runtime.getStatus()
    expect(status.capabilities).toEqual([
      'agent-session.structured.v1',
      'agent-session.structured.registered-agents.v1',
      'agent-session.conversation-stop.v1',
      'agent-session.prompt-cancel.v1',
      'agent-session.repeated-stop.v1'
    ])
  })

  it('builds agentSession.agents roster from core agent.list excluding claude/codex', async () => {
    mockState.coreCall.mockResolvedValueOnce(SAMPLE_AGENTS)
    const runtime = createTauriRuntimeApi()
    const res = await runtime.call({ method: 'agentSession.agents', params: {} })
    expect(res.ok).toBe(true)
    if (res.ok) {
      expect(res.result).toEqual({
        agents: [
          {
            agent: 'antigravity',
            capabilities: {
              rewind: false,
              compact: false,
              threadGoal: false,
              contextUsage: false,
              imagePrompts: false,
              steering: 'queue',
              approvalEnforcement: 'provider'
            }
          },
          {
            agent: 'opencode',
            capabilities: {
              rewind: false,
              compact: false,
              threadGoal: false,
              contextUsage: false,
              imagePrompts: false,
              steering: 'queue',
              approvalEnforcement: 'provider'
            }
          }
        ]
      })
    }
  })

  it('checks agentSession.createSupport for ack gate and orchestrator ownership', async () => {
    mockState.coreCall.mockImplementation(async (method: string) => {
      if (method === 'agent.list') return SAMPLE_AGENTS
      if (method === 'orch.list') return [{ id: 7, project_id: 1, worktree_path: WORKTREE_PATH }]
      return null
    })
    const runtime = createTauriRuntimeApi()

    const claudeNoAck = await runtime.call({
      method: 'agentSession.createSupport',
      params: { worktree: WORKTREE_SELECTOR, agent: 'claude' }
    })
    expect(claudeNoAck.ok && claudeNoAck.result).toEqual({ supported: false, reason: 'agent' })

    const nonOrch = await runtime.call({
      method: 'agentSession.createSupport',
      params: { worktree: 'id:1::D:/other/wt', agent: 'antigravity' }
    })
    expect(nonOrch.ok && nonOrch.result).toEqual({
      supported: false,
      reason: 'workspace-access'
    })

    const okAgy = await runtime.call({
      method: 'agentSession.createSupport',
      params: { worktree: WORKTREE_SELECTOR, agent: 'antigravity' }
    })
    expect(okAgy.ok && okAgy.result).toEqual({ supported: true })
  })

  it('gates Claude chat behind agent.list claude.chat.ack in roster and launch route', async () => {
    const ackedAgents = SAMPLE_AGENTS.map((entry) =>
      entry.id === 'claude' && entry.chat ? { ...entry, chat: { ...entry.chat, ack: true } } : entry
    )
    const caps = [
      STRUCTURED_AGENT_SESSION_RUNTIME_CAPABILITY,
      STRUCTURED_AGENT_SESSION_REGISTERED_AGENTS_RUNTIME_CAPABILITY
    ]

    mockState.coreCall.mockResolvedValueOnce(SAMPLE_AGENTS)
    const runtime = createTauriRuntimeApi()
    const rosterFalse = await runtime.call({ method: 'agentSession.agents', params: {} })
    const agentsFalse =
      rosterFalse.ok && Array.isArray((rosterFalse.result as { agents?: unknown[] })?.agents)
        ? (rosterFalse.result as { agents: Array<{ agent: string }> }).agents.map((a) => a.agent)
        : []
    expect(agentsFalse).not.toContain('claude')
    expect(
      resolveStructuredNativeChatSupport({
        agent: 'claude',
        executionHostId: 'local',
        hostCapabilities: caps,
        hostStructuredAgents: agentsFalse,
        requireHostRegistration: true
      })
    ).toEqual({ supported: false, blocker: 'agent-without-structured-session' })

    mockState.coreCall.mockResolvedValueOnce(ackedAgents)
    const rosterTrue = await runtime.call({ method: 'agentSession.agents', params: {} })
    const agentsTrue =
      rosterTrue.ok && Array.isArray((rosterTrue.result as { agents?: unknown[] })?.agents)
        ? (rosterTrue.result as { agents: Array<{ agent: string }> }).agents.map((a) => a.agent)
        : []
    expect(agentsTrue).toContain('claude')
    expect(
      resolveStructuredNativeChatSupport({
        agent: 'claude',
        executionHostId: 'local',
        hostCapabilities: caps,
        hostStructuredAgents: agentsTrue,
        requireHostRegistration: true
      })
    ).toEqual({ supported: true })
  })

  it('gates Codex chat behind chat.ack_required and ack, enabling imagePrompts when opted in', async () => {
    const codexUnacked = SAMPLE_AGENTS.map((entry) =>
      entry.id === 'codex'
        ? {
            ...entry,
            chat: {
              protocol: 'codex_app_server',
              models: [],
              effort_values: [],
              ack_required: true,
              ack: false
            }
          }
        : entry
    )
    const codexAcked = codexUnacked.map((entry) =>
      entry.id === 'codex' && entry.chat ? { ...entry, chat: { ...entry.chat, ack: true } } : entry
    )
    const caps = [
      STRUCTURED_AGENT_SESSION_RUNTIME_CAPABILITY,
      STRUCTURED_AGENT_SESSION_REGISTERED_AGENTS_RUNTIME_CAPABILITY
    ]
    const runtime = createTauriRuntimeApi()

    mockState.coreCall.mockResolvedValueOnce(codexUnacked)
    const unackedRes = await runtime.call({ method: 'agentSession.agents', params: {} })
    const unackedRows = unackedRes.ok
      ? (unackedRes.result as { agents: Array<{ agent: string }> }).agents
      : []
    expect(unackedRows.map((a) => a.agent)).not.toContain('codex')
    expect(
      resolveStructuredNativeChatSupport({
        agent: 'codex',
        executionHostId: 'local',
        hostCapabilities: caps,
        hostStructuredAgents: unackedRows.map((a) => a.agent),
        requireHostRegistration: true
      })
    ).toEqual({ supported: false, blocker: 'agent-without-structured-session' })

    mockState.coreCall.mockResolvedValueOnce(codexAcked)
    const ackedRes = await runtime.call({ method: 'agentSession.agents', params: {} })
    const ackedRows = ackedRes.ok
      ? (
          ackedRes.result as {
            agents: Array<{ agent: string; capabilities: { imagePrompts: boolean } }>
          }
        ).agents
      : []
    expect(ackedRows.map((a) => a.agent)).toEqual(['antigravity', 'opencode', 'codex'])
    expect(ackedRows.find((a) => a.agent === 'codex')?.capabilities.imagePrompts).toBe(true)
    expect(
      resolveStructuredNativeChatSupport({
        agent: 'codex',
        executionHostId: 'local',
        hostCapabilities: caps,
        hostStructuredAgents: ackedRows.map((a) => a.agent),
        requireHostRegistration: true
      })
    ).toEqual({ supported: true })
  })
})
