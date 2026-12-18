import { beforeEach, describe, expect, it, vi } from 'vitest'

const coreCallMock = vi.fn()

vi.mock('../core/core-client', () => ({
  coreCall: (...args: unknown[]) => coreCallMock(...args),
  isTauriRuntime: () => true
}))

import { dispatchAgentSessionCall } from './dispatch'
import { mapSessionItem } from './item-mapping'
import { handleAgentSessionSend } from './send'
import {
  getSessionMeta,
  getTargetSelection,
  registerSession,
  resetAgentSessionRegistryForTests
} from './session-registry'

function sendParams(targetSelection?: unknown) {
  return {
    envelope: {
      sessionId: '1',
      clientOperationId: 'op-1',
      expectedRuntimeFence: 1,
      payloadFingerprint: 'fp-1'
    },
    body: {
      kind: 'message',
      role: 'user',
      blocks: [{ type: 'text', text: 'hello' }]
    },
    ...(targetSelection !== undefined ? { targetSelection } : {})
  }
}

describe('agent-session target selection and send', () => {
  beforeEach(() => {
    coreCallMock.mockReset()
    resetAgentSessionRegistryForTests()
    registerSession(1, 'sess-1', { workspaceId: '1::/wt', agent: 'antigravity' })
  })

  it('stages targetSelection via agentSession.setTargetSelection and applies switch_agent before send', async () => {
    const staged = await dispatchAgentSessionCall('agentSession.setTargetSelection', {
      envelope: { sessionId: 'sess-1', clientOperationId: 'op-0', expectedRuntimeFence: 1, payloadFingerprint: 'fp-0' },
      targetSelection: { agent: 'opencode', options: { model: 'opencode/big-pickle' } }
    })
    expect(staged).toMatchObject({
      ok: true,
      result: {
        ok: true,
        value: {
          stagedTargetSelection: { agent: 'opencode', options: { model: 'opencode/big-pickle' } }
        }
      }
    })
    expect(getTargetSelection(1)).toEqual({
      agent: 'opencode',
      options: { model: 'opencode/big-pickle' }
    })

    coreCallMock.mockImplementation(async (method: string) => {
      if (method === 'session.switch_agent') return { ok: true }
      if (method === 'session.send') return { item_id: 'item-2' }
      return {}
    })

    const res = await handleAgentSessionSend(sendParams())
    expect(res).toMatchObject({ ok: true, result: { ok: true } })
    expect(coreCallMock.mock.calls.map((c) => c[0])).toEqual(['session.switch_agent', 'session.send'])
    expect(coreCallMock.mock.calls[0][1]).toEqual({
      orchestrator_id: 1,
      agent: 'opencode',
      model: 'opencode/big-pickle'
    })
    expect(getSessionMeta(1)).toMatchObject({
      agent: 'opencode',
      model: 'opencode/big-pickle'
    })
    expect(getTargetSelection(1)).toBeUndefined()
  })

  it('calls session.set_model before session.send when agent is the same but model differs', async () => {
    coreCallMock.mockImplementation(async (method: string) => {
      if (method === 'session.history') {
        return { items: [], state: 'idle', models: [], current_model: 'gemini-4-hydrogen', effort_values: [], current_effort: null }
      }
      if (method === 'session.set_model') return { ok: true }
      if (method === 'session.send') return { item_id: 'item-3' }
      return {}
    })

    const res = await handleAgentSessionSend(
      sendParams({ agent: 'antigravity', options: { model: 'gemini-4-hydrogen-high' } })
    )
    expect(res).toMatchObject({ ok: true, result: { ok: true } })
    expect(coreCallMock.mock.calls.map((c) => c[0])).toEqual([
      'session.history',
      'session.set_model',
      'session.send'
    ])
    expect(coreCallMock.mock.calls[1][1]).toEqual({
      orchestrator_id: 1,
      model: 'gemini-4-hydrogen-high'
    })
  })

  it('calls only session.send when agent and model already match', async () => {
    coreCallMock.mockImplementation(async (method: string) => {
      if (method === 'session.history') {
        return { items: [], state: 'idle', models: [], current_model: 'gemini-4-hydrogen', effort_values: [], current_effort: null }
      }
      if (method === 'session.send') return { item_id: 'item-4' }
      return {}
    })

    const res = await handleAgentSessionSend(
      sendParams({ agent: 'antigravity', options: { model: 'gemini-4-hydrogen' } })
    )
    expect(res).toMatchObject({ ok: true, result: { ok: true } })
    expect(coreCallMock.mock.calls.map((c) => c[0])).toEqual(['session.history', 'session.send'])
    expect(coreCallMock.mock.calls[1][1]).toEqual({
      orchestrator_id: 1,
      text: 'hello',
      client_message_id: 'op-1'
    })
  })

  it('does not call session.send and returns refusal when switch_agent fails', async () => {
    coreCallMock.mockImplementation(async (method: string) => {
      if (method === 'session.switch_agent') throw new Error('agent opencode tidak terpasang')
      return {}
    })

    const res = await handleAgentSessionSend(
      sendParams({ agent: 'opencode', options: { model: 'opencode/big-pickle' } })
    )
    expect(res).toMatchObject({
      ok: true,
      result: {
        ok: false,
        refusal: {
          code: 'agent_session_operation_invalid',
          message: 'agent opencode tidak terpasang'
        }
      }
    })
    expect(coreCallMock.mock.calls.map((c) => c[0])).toEqual(['session.switch_agent'])
    expect(getSessionMeta(1)?.agent).toBe('antigravity')
  })

  it('forwards image-ref and file attachments in session.send', async () => {
    coreCallMock.mockResolvedValue({ item_id: 'item-5' })

    const res = await handleAgentSessionSend({
      envelope: {
        sessionId: '1',
        clientOperationId: 'op-att',
        expectedRuntimeFence: 1,
        payloadFingerprint: 'fp-att'
      },
      body: {
        kind: 'message',
        role: 'user',
        blocks: [
          { type: 'text', text: 'check this' },
          { type: 'image-ref', path: '/tmp/pic.png' },
          { type: 'file', path: '/tmp/doc.pdf' }
        ]
      }
    })

    expect(res).toMatchObject({ ok: true, result: { ok: true } })
    expect(coreCallMock).toHaveBeenCalledWith('session.send', {
      orchestrator_id: 1,
      text: 'check this',
      client_message_id: 'op-att',
      attachments: [
        { path: '/tmp/pic.png', mime: 'image/png' },
        { path: '/tmp/doc.pdf' }
      ]
    })
  })

  it('maps user history item attachments back to image-ref blocks', () => {
    const mapped = mapSessionItem(
      {
        item_id: 'item-6',
        seq: 6,
        kind: 'user',
        text: 'look',
        attachments: [{ path: '/data/attachments/1/paste-1.png', mime: 'image/png' }]
      },
      1,
      1000
    )
    expect(mapped.body).toEqual({
      kind: 'message',
      role: 'user',
      blocks: [
        { type: 'text', text: 'look' },
        { type: 'image-ref', path: '/data/attachments/1/paste-1.png' }
      ]
    })
  })
})
