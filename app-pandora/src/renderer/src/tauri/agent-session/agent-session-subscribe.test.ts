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
import { registerSession, resetAgentSessionRegistryForTests } from './session-registry'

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

describe('Tauri agent-session subscribe', () => {
  beforeEach(() => {
    mockState.coreCall.mockReset()
    mockState.eventListeners.clear()
    mockState.reconnectListeners.clear()
    resetAgentSessionRegistryForTests()
  })

  it('streams snapshot then filtered batches and detaches listeners on unsubscribe', async () => {
    registerSession(9)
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
