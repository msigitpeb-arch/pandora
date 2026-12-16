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

import { createTauriRuntimeApi } from '../api/runtime-api'
import { resetAgentSessionRegistryForTests } from './session-registry'

const WORKTREE_PATH = 'D:/wt/or1-chat'
const WORKTREE_SELECTOR = `id:1::${WORKTREE_PATH}`

function emitCoreEvent(topic: string, data: Record<string, unknown>): void {
  for (const cb of mockState.eventListeners.get(topic) ?? []) {
    cb(data)
  }
}

function emitCoreReconnect(): void {
  for (const cb of mockState.reconnectListeners) {
    cb()
  }
}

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

describe('Tauri agent-session adapter (T4a)', () => {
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
      'agent-session.structured.registered-agents.v1'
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

  it('creates chat via orch.set_chat, sends firstMessage, and returns AttachResult', async () => {
    const calls: Array<{ method: string; params: unknown }> = []
    mockState.coreCall.mockImplementation(async (method: string, params: Record<string, unknown>) => {
      calls.push({ method, params })
      if (method === 'orch.list') return [{ id: 12, project_id: 1, worktree_path: WORKTREE_PATH }]
      if (method === 'orch.set_chat') {
        return { id: 12, project_id: 1, agent: 'agy', open_in: 'chat', worktree_path: WORKTREE_PATH }
      }
      if (method === 'session.send') return { item_id: 'item-1' }
      if (method === 'session.history') {
        return {
          items: [{ item_id: 'item-1', seq: 1, kind: 'user', text: 'line 1\nline 2' }],
          state: 'working',
          models: [],
          current_model: null,
          effort_values: [],
          current_effort: null
        }
      }
      return null
    })
    const runtime = createTauriRuntimeApi()
    const res = await runtime.call({
      method: 'agentSession.create',
      params: {
        envelope: {
          sessionId: 'orca-session-abc123',
          clientOperationId: 'op-1',
          expectedRuntimeFence: null,
          payloadFingerprint: '0'.repeat(64)
        },
        worktree: WORKTREE_SELECTOR,
        agent: 'antigravity',
        options: { model: 'gemini-4-hydrogen', effort: 'high' },
        firstMessage: {
          clientMessageId: 'cm-1',
          body: {
            kind: 'message',
            role: 'user',
            blocks: [
              { type: 'text', text: 'line 1' },
              { type: 'text', text: 'line 2' }
            ]
          }
        }
      }
    })

    expect(calls.map((c) => c.method)).toEqual([
      'orch.list',
      'orch.set_chat',
      'session.send',
      'session.history'
    ])
    expect(calls[1].params).toEqual({
      id: 12,
      agent: 'agy',
      model: 'gemini-4-hydrogen',
      effort: 'high'
    })
    expect(calls[2].params).toEqual({ orchestrator_id: 12, text: 'line 1\nline 2' })
    expect(res.ok).toBe(true)
    if (res.ok) {
      expect(res.result).toMatchObject({
        ok: true,
        replayed: false,
        fence: 1,
        cursor: { epoch: 'core-12', sequence: 1 },
        value: {
          sessionId: '12',
          fence: 1,
          unconfirmedClientMessageIds: [],
          page: {
            sessionId: '12',
            epoch: 'core-12',
            direction: 'tail',
            hasOlder: false,
            hasNewer: false,
            window: {
              oldest: { epoch: 'core-12', sequence: 1 },
              newest: { epoch: 'core-12', sequence: 1 },
              nextCursor: { epoch: 'core-12', sequence: 1 }
            }
          }
        }
      })
    }

    const closeRes = await runtime.call({ method: 'agentSession.close', params: { sessionId: '12' } })
    expect(closeRes.ok).toBe(true)
    expect(calls.some((c) => c.method === 'orch.remove')).toBe(false)
  })

  it('returns wire refusal on busy send and non-text blocks/skills, and ok submission on send', async () => {
    const runtime = createTauriRuntimeApi()
    const nonText = await runtime.call({
      method: 'agentSession.send',
      params: {
        envelope: {
          sessionId: '5',
          clientOperationId: 'cm-img',
          expectedRuntimeFence: 1,
          payloadFingerprint: 'a'.repeat(64)
        },
        body: {
          kind: 'message',
          role: 'user',
          blocks: [{ type: 'image-ref', path: '/tmp/a.png' }]
        }
      }
    })
    expect(nonText.ok).toBe(true)
    if (nonText.ok) {
      expect(nonText.result).toMatchObject({
        ok: false,
        refusal: { code: 'agent_session_operation_invalid', details: { reason: 'requestMalformed' } }
      })
    }

    mockState.coreCall.mockRejectedValueOnce(new Error('agent masih bekerja'))
    const busy = await runtime.call({
      method: 'agentSession.send',
      params: {
        envelope: {
          sessionId: '5',
          clientOperationId: 'cm-busy',
          expectedRuntimeFence: 1,
          payloadFingerprint: 'b'.repeat(64)
        },
        body: { kind: 'message', role: 'user', blocks: [{ type: 'text', text: 'hi' }] }
      }
    })
    expect(busy.ok).toBe(true)
    if (busy.ok) {
      expect(busy.result).toMatchObject({
        ok: false,
        refusal: { code: 'agent_session_operation_invalid', details: { reason: 'turnActive' } }
      })
    }

    mockState.coreCall.mockResolvedValueOnce({ item_id: 'item-3' })
    const sent = await runtime.call({
      method: 'agentSession.send',
      params: {
        envelope: {
          sessionId: '5',
          clientOperationId: 'cm-ok',
          expectedRuntimeFence: 1,
          payloadFingerprint: 'c'.repeat(64)
        },
        body: { kind: 'message', role: 'user', blocks: [{ type: 'text', text: 'hello' }] }
      }
    })
    expect(sent.ok).toBe(true)
    if (sent.ok) {
      expect(sent.result).toMatchObject({
        ok: true,
        fence: 1,
        cursor: { epoch: 'core-5', sequence: 3 },
        value: {
          clientMessageId: 'cm-ok',
          submission: {
            clientMessageId: 'cm-ok',
            dispatchState: 'accepted',
            providerItemId: 'item-3'
          }
        }
      })
    }
  })

  it('streams snapshot then filtered batches and detaches listeners on unsubscribe', async () => {
    mockState.coreCall.mockResolvedValue({
      items: [],
      state: 'idle',
      models: [],
      current_model: null,
      effort_values: [],
      current_effort: null
    })
    const runtime = createTauriRuntimeApi()
    const frames: unknown[] = []
    const sub = await runtime.subscribe(
      { method: 'agentSession.subscribe', params: { sessionId: '9' } },
      (resp) => {
        if (resp.ok) frames.push(resp.result)
      }
    )

    expect(frames[0]).toMatchObject({ type: 'snapshot', sessionId: '9', fence: 1 })

    emitCoreEvent('session_item', {
      orchestrator_id: 99,
      item: { item_id: 'item-1', seq: 1, kind: 'agent', text: 'ignored' }
    })
    expect(frames).toHaveLength(1)

    emitCoreEvent('session_item', {
      orchestrator_id: 9,
      item: { item_id: 'item-1', seq: 1, kind: 'agent', text: 'hel' }
    })
    emitCoreEvent('session_item', {
      orchestrator_id: 9,
      item: { item_id: 'item-1', seq: 1, kind: 'agent', text: 'hello' }
    })
    emitCoreEvent('session_state', { orchestrator_id: 9, state: 'working' })

    expect(frames).toHaveLength(4)
    expect(frames[1]).toMatchObject({
      type: 'batch',
      sessionId: '9',
      batch: {
        cursor: { epoch: 'core-9', sequence: 1 },
        items: [{ itemId: 'item-1', revision: 1 }]
      }
    })
    expect(frames[2]).toMatchObject({
      type: 'batch',
      sessionId: '9',
      batch: {
        items: [{ itemId: 'item-1', revision: 2 }]
      }
    })
    expect(frames[3]).toMatchObject({
      type: 'batch',
      sessionId: '9',
      working: true,
      batch: { items: [] }
    })

    emitCoreReconnect()
    await vi.waitFor(() => expect(frames).toHaveLength(5))
    expect(frames[4]).toMatchObject({ type: 'reset', sessionId: '9', fence: 1 })

    sub.unsubscribe()
    expect(mockState.eventListeners.get('session_item')?.size ?? 0).toBe(0)
    expect(mockState.eventListeners.get('session_state')?.size ?? 0).toBe(0)
    expect(mockState.reconnectListeners.size).toBe(0)

    emitCoreEvent('session_item', {
      orchestrator_id: 9,
      item: { item_id: 'item-2', seq: 2, kind: 'agent', text: 'after unsub' }
    })
    expect(frames).toHaveLength(5)
  })
})
