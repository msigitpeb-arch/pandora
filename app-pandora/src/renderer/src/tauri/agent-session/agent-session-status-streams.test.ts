import { beforeEach, describe, expect, it, vi } from 'vitest'

type EventCb = (data: Record<string, unknown>) => void

const mockState = vi.hoisted(() => ({
  coreCall: vi.fn(),
  eventListeners: new Map<string, Set<EventCb>>()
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
  onCoreReconnect: () => () => {}
}))

import { createTauriRuntimeApi } from '../api/runtime-api'
import { registerSession, resetAgentSessionRegistryForTests } from './session-registry'

function emitCoreEvent(topic: string, data: Record<string, unknown>): void {
  for (const cb of mockState.eventListeners.get(topic) ?? []) {
    cb(data)
  }
}

describe('Tauri agent-session status and turn completion streams', () => {
  beforeEach(() => {
    mockState.coreCall.mockReset()
    mockState.eventListeners.clear()
    resetAgentSessionRegistryForTests()
  })

  it('streams status on session_state, filters orchestrator_id, and detaches on unsubscribe', async () => {
    registerSession(7, undefined, { workspaceId: 'id:1::D:/wt/a', agent: 'antigravity' })
    const runtime = createTauriRuntimeApi()
    const frames: unknown[] = []
    const sub = await runtime.subscribe(
      { method: 'agentSession.subscribeStatus', params: { sessionId: '7' } },
      (resp) => {
        if (resp.ok) frames.push(resp.result)
      }
    )

    expect(frames[0]).toEqual({ type: 'snapshot', sessions: [] })

    emitCoreEvent('session_state', { orchestrator_id: 99, state: 'working' })
    expect(frames).toHaveLength(1)

    emitCoreEvent('session_state', { orchestrator_id: 7, state: 'working' })
    emitCoreEvent('session_state', { orchestrator_id: 7, state: 'blocked' })
    emitCoreEvent('session_state', { orchestrator_id: 7, state: 'idle' })

    expect(frames).toHaveLength(4)
    expect(frames[1]).toMatchObject({
      type: 'status',
      session: {
        sessionId: '7',
        workspaceId: 'id:1::D:/wt/a',
        agent: 'antigravity',
        status: 'working'
      }
    })
    expect(frames[2]).toMatchObject({
      type: 'status',
      session: { sessionId: '7', status: 'attention' }
    })
    expect(frames[3]).toMatchObject({
      type: 'status',
      session: { sessionId: '7', status: 'idle' }
    })

    sub.unsubscribe()
    expect(mockState.eventListeners.get('session_state')?.size ?? 0).toBe(0)
    emitCoreEvent('session_state', { orchestrator_id: 7, state: 'working' })
    expect(frames).toHaveLength(4)
  })

  it('streams turn completions on turn_end items and detaches on unsubscribe', async () => {
    registerSession(11, undefined, { workspaceId: 'id:1::D:/wt/b', agent: 'opencode' })
    const runtime = createTauriRuntimeApi()
    const events: unknown[] = []
    const sub = await runtime.subscribe(
      { method: 'agentSession.subscribeTurnCompletions', params: { includePrompts: true } },
      (resp) => {
        if (resp.ok) events.push(resp.result)
      }
    )

    emitCoreEvent('session_item', {
      orchestrator_id: 11,
      item: { item_id: 'item-1', seq: 1, kind: 'agent', text: 'working' }
    })
    expect(events).toHaveLength(0)

    emitCoreEvent('session_item', {
      orchestrator_id: 11,
      item: { item_id: 'item-2', seq: 2, kind: 'turn_end', stop_reason: 'end_turn', duration_ms: 42 }
    })
    emitCoreEvent('session_item', {
      orchestrator_id: 11,
      item: { item_id: 'item-3', seq: 3, kind: 'turn_end', stop_reason: 'cancelled', duration_ms: 5 }
    })

    expect(events).toHaveLength(2)
    expect(events[0]).toMatchObject({
      type: 'completion',
      completion: {
        sessionId: '11',
        turnId: 'item-2',
        outcome: 'success',
        scope: { executionHostId: 'local', workspaceId: 'id:1::D:/wt/b' }
      }
    })
    expect(events[1]).toMatchObject({
      type: 'completion',
      completion: { sessionId: '11', turnId: 'item-3', outcome: 'cancellation' }
    })

    sub.unsubscribe()
    expect(mockState.eventListeners.get('session_item')?.size ?? 0).toBe(0)
    emitCoreEvent('session_item', {
      orchestrator_id: 11,
      item: { item_id: 'item-4', seq: 4, kind: 'turn_end', stop_reason: 'end_turn', duration_ms: 1 }
    })
    expect(events).toHaveLength(2)
  })

  it('uses registered Orca alias sessionId in status and turn completion frames', async () => {
    const aliasId = '11111111-2222-4333-8444-555555555555'
    registerSession(21, aliasId, { workspaceId: '1::D:/wt/alias', agent: 'antigravity' })
    const runtime = createTauriRuntimeApi()
    const statusFrames: unknown[] = []
    const completionFrames: unknown[] = []
    const subStatus = await runtime.subscribe(
      { method: 'agentSession.subscribeStatus', params: { sessionId: aliasId } },
      (resp) => {
        if (resp.ok) statusFrames.push(resp.result)
      }
    )
    const subCompletion = await runtime.subscribe(
      { method: 'agentSession.subscribeTurnCompletions', params: { includePrompts: true } },
      (resp) => {
        if (resp.ok) completionFrames.push(resp.result)
      }
    )

    emitCoreEvent('session_state', { orchestrator_id: 21, state: 'working' })
    emitCoreEvent('session_item', {
      orchestrator_id: 21,
      item: { item_id: 'item-9', seq: 9, kind: 'turn_end', stop_reason: 'end_turn', duration_ms: 10 }
    })

    expect(statusFrames[1]).toMatchObject({
      type: 'status',
      session: { sessionId: aliasId, status: 'working', hostExecutionOwned: true }
    })
    expect(completionFrames[0]).toMatchObject({
      type: 'completion',
      completion: { sessionId: aliasId, turnId: 'item-9', outcome: 'success' }
    })

    subStatus.unsubscribe()
    subCompletion.unsubscribe()
  })
})
