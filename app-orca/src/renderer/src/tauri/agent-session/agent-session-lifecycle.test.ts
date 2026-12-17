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
import { registerSession, resetAgentSessionRegistryForTests, resolveOrchByWorktree } from './session-registry'

const WORKTREE_PATH = 'D:/wt/or1-chat'
const WORKTREE_SELECTOR = `id:1::${WORKTREE_PATH}`

describe('Tauri agent-session create and send lifecycle', () => {
  beforeEach(() => {
    mockState.coreCall.mockReset()
    mockState.eventListeners.clear()
    mockState.reconnectListeners.clear()
    resetAgentSessionRegistryForTests()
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
      'setting.set',
      'setting.set',
      'session.send',
      'session.history'
    ])
    expect(calls[1].params).toEqual({
      id: 12,
      agent: 'agy',
      model: 'gemini-4-hydrogen',
      effort: 'high'
    })
    expect(calls[2].params).toEqual({
      key: 'agent_session.alias.orca-session-abc123',
      value: 12
    })
    expect(calls[3].params).toEqual({
      key: 'agent_session.orch_alias.12',
      value: 'orca-session-abc123'
    })
    expect(calls[4].params).toEqual({ orchestrator_id: 12, text: 'line 1\nline 2' })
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
    registerSession(5)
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

    mockState.coreCall.mockRejectedValueOnce(
      new Error('The agent is still working. Wait for it to finish, then try again.')
    )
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

  it('resolves two roots sharing a path by suffix and creates child on second agentSession.create', async () => {
    mockState.coreCall.mockImplementation(async (method: string) => {
      if (method === 'orch.list') {
        return [
          { id: 10, project_id: 1, worktree_path: WORKTREE_PATH, parent_id: null },
          { id: 11, project_id: 1, worktree_path: WORKTREE_PATH, parent_id: 10 },
          { id: 12, project_id: 1, worktree_path: WORKTREE_PATH, parent_id: null }
        ]
      }
      return null
    })

    const firstRoot = await resolveOrchByWorktree(WORKTREE_SELECTOR)
    const secondRoot = await resolveOrchByWorktree(`${WORKTREE_SELECTOR}#orch-12`)
    expect(firstRoot?.id).toBe(10)
    expect(secondRoot?.id).toBe(12)

    mockState.coreCall.mockReset()
    const calls: Array<{ method: string; params: unknown }> = []
    mockState.coreCall.mockImplementation(async (method: string, params: Record<string, unknown>) => {
      calls.push({ method, params })
      if (method === 'orch.list') {
        return [{ id: 10, project_id: 1, worktree_path: WORKTREE_PATH, open_in: 'chat', parent_id: null }]
      }
      if (method === 'orch.create') {
        return { id: 25, project_id: 1, parent_id: 10, agent: 'claude', open_in: 'chat', worktree_path: WORKTREE_PATH }
      }
      if (method === 'session.history') {
        return {
          items: params.orchestrator_id === 10 ? [{ item_id: 'item-1', seq: 1, kind: 'user', text: 'hi' }] : [],
          state: 'idle',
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
          sessionId: 'orca-session-second',
          clientOperationId: 'op-2',
          expectedRuntimeFence: null,
          payloadFingerprint: '0'.repeat(64)
        },
        worktree: WORKTREE_SELECTOR,
        agent: 'claude',
        options: { model: 'sonnet', effort: 'medium' }
      }
    })

    expect(calls.some((c) => c.method === 'orch.create')).toBe(true)
    const createParams = calls.find((c) => c.method === 'orch.create')?.params
    expect(createParams).toEqual({
      project_id: 1,
      parent_id: 10,
      agent: 'claude',
      open_in: 'chat',
      model: 'sonnet',
      effort: 'medium'
    })
    expect(res.ok).toBe(true)
    if (res.ok) {
      expect(res.result).toMatchObject({ ok: true, value: { sessionId: '25' } })
    }
  })
})
