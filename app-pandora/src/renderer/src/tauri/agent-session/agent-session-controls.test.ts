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

const envelope = (sessionId: string, clientOperationId = 'op-1') => ({
  sessionId,
  clientOperationId,
  expectedRuntimeFence: 1,
  payloadFingerprint: '0'.repeat(64)
})

describe('Tauri agent-session controls (cancel, approval, options, hold)', () => {
  beforeEach(() => {
    mockState.coreCall.mockReset()
    mockState.eventListeners.clear()
    resetAgentSessionRegistryForTests()
  })

  it('cancels active turn via session.cancel with orchestrator_id', async () => {
    registerSession(14)
    mockState.coreCall.mockResolvedValueOnce({ ok: true })
    const runtime = createTauriRuntimeApi()
    const res = await runtime.call({
      method: 'agentSession.cancel',
      params: { envelope: envelope('14'), turnId: 'turn-1' }
    })
    expect(mockState.coreCall).toHaveBeenCalledWith('session.cancel', { orchestrator_id: 14 })
    expect(res.ok && res.result).toMatchObject({
      ok: true,
      replayed: false,
      fence: 1,
      value: { turnId: 'turn-1', cancelled: true }
    })
  })

  it('maps respondToApproval itemId to request_id and option_id, and refuses unknown itemId', async () => {
    registerSession(8)
    mockState.coreCall.mockImplementation(async (method: string) => {
      if (method === 'session.history') {
        return {
          items: [
            {
              item_id: 'item-5',
              seq: 5,
              kind: 'permission',
              request_id: 'perm-42',
              title: 'Run bash',
              options: [
                { id: 'allow-once', name: 'Allow once', kind: 'allow_once' },
                { id: 'reject-once', name: 'Reject', kind: 'reject_once' }
              ],
              status: 'pending'
            }
          ],
          state: 'blocked',
          models: [],
          current_model: null,
          effort_values: [],
          current_effort: null
        }
      }
      return { ok: true }
    })
    const runtime = createTauriRuntimeApi()

    const unknownRes = await runtime.call({
      method: 'agentSession.respondToApproval',
      params: {
        envelope: envelope('8', 'op-unk'),
        itemId: 'missing-item',
        expectedRevision: 1,
        optionId: 'allow-once'
      }
    })
    expect(unknownRes.ok && unknownRes.result).toMatchObject({
      ok: false,
      refusal: { code: 'agent_session_operation_invalid', details: { reason: 'promptGone' } }
    })
    expect(mockState.coreCall).not.toHaveBeenCalledWith('session.permission', expect.anything())

    const okRes = await runtime.call({
      method: 'agentSession.respondToApproval',
      params: {
        envelope: envelope('8', 'op-allow'),
        itemId: 'item-5',
        expectedRevision: 1,
        optionId: 'allow-once'
      }
    })
    expect(mockState.coreCall).toHaveBeenCalledWith('session.permission', {
      orchestrator_id: 8,
      request_id: 'perm-42',
      option_id: 'allow-once'
    })
    expect(okRes.ok && okRes.result).toMatchObject({
      ok: true,
      value: {
        itemId: 'item-5',
        resolution: { state: 'resolved', selectedOptionId: 'allow-once', resolvedBy: 'local' }
      }
    })
  })

  it('reads options from session.history and sets model/effort via session.set_model', async () => {
    registerSession(3)
    mockState.coreCall.mockResolvedValueOnce({
      items: [],
      state: 'idle',
      models: [
        { id: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro' },
        { id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash' }
      ],
      current_model: 'gemini-2.5-pro',
      effort_values: [
        { id: 'low', name: 'Low' },
        { id: 'high', name: 'High' }
      ],
      current_effort: 'high'
    })
    const runtime = createTauriRuntimeApi()
    const optsRes = await runtime.call({ method: 'agentSession.options', params: { sessionId: '3' } })
    expect(optsRes.ok && optsRes.result).toMatchObject({
      listedModelIds: ['gemini-2.5-pro', 'gemini-2.5-flash'],
      current: { model: 'gemini-2.5-pro', effort: 'high' },
      models: [
        {
          id: 'gemini-2.5-pro',
          label: 'Gemini 2.5 Pro',
          isDefault: true,
          defaultEffort: 'high',
          efforts: [
            { value: 'low', label: 'Low' },
            { value: 'high', label: 'High' }
          ]
        },
        { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash', isDefault: false }
      ]
    })

    mockState.coreCall.mockResolvedValueOnce({ ok: true })
    const setModelRes = await runtime.call({
      method: 'agentSession.setOption',
      params: { envelope: envelope('3', 'op-m'), key: 'model', value: 'gemini-2.5-flash' }
    })
    expect(mockState.coreCall).toHaveBeenLastCalledWith('session.set_model', {
      orchestrator_id: 3,
      model: 'gemini-2.5-flash'
    })
    expect(setModelRes.ok && setModelRes.result).toMatchObject({
      ok: true,
      value: { key: 'model', value: 'gemini-2.5-flash', options: { model: 'gemini-2.5-flash' } }
    })

    mockState.coreCall.mockResolvedValueOnce({ ok: true })
    const setEffortRes = await runtime.call({
      method: 'agentSession.setOption',
      params: { envelope: envelope('3', 'op-e'), key: 'effort', value: 'low' }
    })
    expect(mockState.coreCall).toHaveBeenLastCalledWith('session.set_model', {
      orchestrator_id: 3,
      effort: 'low'
    })
    expect(setEffortRes.ok && setEffortRes.result).toMatchObject({
      ok: true,
      value: { key: 'effort', value: 'low', options: { effort: 'low' } }
    })
  })

  it('handles agentSession.hold without core state side effects', async () => {
    const runtime = createTauriRuntimeApi()
    const holdRes = await runtime.call({
      method: 'agentSession.hold',
      params: { sessionId: '10', holderId: 'tab-1' }
    })
    expect(holdRes.ok && holdRes.result).toEqual({ held: true })
    expect(mockState.coreCall).not.toHaveBeenCalled()
  })
})
