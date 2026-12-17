import { beforeEach, describe, expect, it, vi } from 'vitest'

type EventCb = (data: Record<string, unknown>) => void

const mockState = vi.hoisted(() => ({
  coreCall: vi.fn(),
  settings: new Map<string, unknown>(),
  orches: [] as Array<{ id: number; project_id: number; worktree_path: string; agent?: string; open_in?: string | null }>,
  eventListeners: new Map<string, Set<EventCb>>()
}))

vi.mock('../core/core-client', () => ({
  isTauriRuntime: () => true,
  coreCall: (method: string, params?: Record<string, unknown>) => mockState.coreCall(method, params),
  onCoreEvent: (topic: string, cb: EventCb) => {
    let set = mockState.eventListeners.get(topic)
    if (!set) {
      set = new Set()
      mockState.eventListeners.set(topic, set)
    }
    set.add(cb)
    return () => set?.delete(cb)
  },
  onCoreReconnect: () => () => {}
}))

import { createTauriRuntimeApi } from '../api/runtime-api'
import { resetAgentSessionRegistryForTests } from './session-registry'

const UUID = 'f64c474e-ce5e-400c-90ee-363533999dbc'
const WORKTREE_PATH = 'D:/wt/alias-chat'

function setupCoreMock(): void {
  mockState.coreCall.mockImplementation(async (method: string, params: Record<string, unknown> = {}) => {
    if (method === 'setting.set') {
      mockState.settings.set(String(params.key), params.value)
      return { ok: true }
    }
    if (method === 'setting.get') {
      return { value: mockState.settings.get(String(params.key)) ?? null }
    }
    if (method === 'project.list') return [{ id: 1, path: 'D:/repo', name: 'repo', created_at: 1 }]
    if (method === 'orch.list') return mockState.orches
    if (method === 'orch.set_chat') {
      const target = mockState.orches.find((o) => o.id === params.id)
      if (target) target.open_in = 'chat'
      return target ?? null
    }
    if (method === 'session.history') {
      return {
        items: [{ item_id: 'item-1', seq: 1, kind: 'user', text: 'hi' }],
        state: 'idle',
        models: [{ id: 'm1', name: 'Model 1' }],
        current_model: 'm1',
        effort_values: [{ id: 'high', name: 'High' }],
        current_effort: 'high'
      }
    }
    if (method === 'session.send') return { item_id: 'item-2' }
    if (method === 'session.cancel' || method === 'session.set_model') return { ok: true }
    return null
  })
}

const envelope = (sessionId: string) => ({
  sessionId,
  clientOperationId: 'op-1',
  expectedRuntimeFence: 1,
  payloadFingerprint: '0'.repeat(64)
})

describe('Tauri agent-session alias persistence and reload recovery', () => {
  beforeEach(() => {
    mockState.coreCall.mockReset()
    mockState.settings.clear()
    mockState.orches = [{ id: 42, project_id: 1, worktree_path: WORKTREE_PATH, agent: 'agy', open_in: 'chat' }]
    mockState.eventListeners.clear()
    resetAgentSessionRegistryForTests()
    setupCoreMock()
  })

  it('persists alias on create and resolves UUID across empty registry reload', async () => {
    mockState.orches[0].open_in = 'terminal'
    const runtime = createTauriRuntimeApi()
    const created = await runtime.call({
      method: 'agentSession.create',
      params: { envelope: envelope(UUID), worktree: `id:1::${WORKTREE_PATH}`, agent: 'antigravity' }
    })
    expect(created.ok).toBe(true)
    expect(mockState.settings.get(`agent_session.alias.${UUID}`)).toBe(42)
    expect(mockState.settings.get('agent_session.orch_alias.42')).toBe(UUID)

    resetAgentSessionRegistryForTests()
    mockState.coreCall.mockClear()

    const hist = await runtime.call({ method: 'agentSession.history', params: { sessionId: UUID } })
    expect(hist.ok && hist.result).toMatchObject({ ok: true, page: { sessionId: UUID, epoch: 'core-42' } })
    expect(mockState.coreCall).toHaveBeenCalledWith('setting.get', { key: `agent_session.alias.${UUID}` })

    mockState.coreCall.mockClear()
    const frames: unknown[] = []
    const sub = await runtime.subscribe(
      { method: 'agentSession.subscribe', params: { sessionId: UUID } },
      (resp) => frames.push(resp)
    )
    expect(frames[0]).toMatchObject({ ok: true, result: { type: 'snapshot', sessionId: UUID } })
    sub.unsubscribe()
    expect(mockState.coreCall).not.toHaveBeenCalledWith('setting.get', expect.anything())
  })

  it('resolves persisted UUID alias for send, options, setOption, cancel, and status streams', async () => {
    mockState.settings.set(`agent_session.alias.${UUID}`, 42)
    const runtime = createTauriRuntimeApi()

    const sendRes = await runtime.call({
      method: 'agentSession.send',
      params: { envelope: envelope(UUID), body: { kind: 'message', role: 'user', blocks: [{ type: 'text', text: 'yo' }] } }
    })
    expect(sendRes.ok && sendRes.result).toMatchObject({ ok: true, cursor: { epoch: 'core-42' } })

    resetAgentSessionRegistryForTests()
    const optsRes = await runtime.call({ method: 'agentSession.options', params: { sessionId: UUID } })
    expect(optsRes.ok && optsRes.result).toMatchObject({ listedModelIds: ['m1'] })

    resetAgentSessionRegistryForTests()
    const setOptRes = await runtime.call({
      method: 'agentSession.setOption',
      params: { envelope: envelope(UUID), key: 'model', value: 'm1' }
    })
    expect(setOptRes.ok && setOptRes.result).toMatchObject({ ok: true, value: { key: 'model', value: 'm1' } })

    resetAgentSessionRegistryForTests()
    const cancelRes = await runtime.call({ method: 'agentSession.cancel', params: { envelope: envelope(UUID) } })
    expect(cancelRes.ok && cancelRes.result).toMatchObject({ ok: true, value: { cancelled: true } })

    resetAgentSessionRegistryForTests()
    const statusFrames: unknown[] = []
    const statusSub = await runtime.subscribe(
      { method: 'agentSession.subscribeStatus', params: { sessionId: UUID } },
      (resp) => statusFrames.push(resp)
    )
    for (const cb of mockState.eventListeners.get('session_state') ?? []) {
      cb({ orchestrator_id: 42, state: 'working' })
    }
    expect(statusFrames.some((f) => (f as { ok?: boolean; result?: { type?: string } }).result?.type === 'status')).toBe(true)
    statusSub.unsubscribe()
  })

  it('builds subscribeStatus snapshot with aliased chat sessions and uses alias on subsequent status events after reload', async () => {
    mockState.settings.set(`agent_session.alias.${UUID}`, 42)
    mockState.settings.set('agent_session.orch_alias.42', UUID)
    mockState.orches = [
      { id: 42, project_id: 1, worktree_path: WORKTREE_PATH, agent: 'agy', open_in: 'chat' },
      { id: 43, project_id: 1, worktree_path: 'D:/wt/unaliased', agent: 'agy', open_in: 'chat' },
      { id: 44, project_id: 1, worktree_path: 'D:/wt/term', agent: 'agy', open_in: 'terminal' }
    ]
    mockState.coreCall.mockImplementation(async (method: string, params: Record<string, unknown> = {}) => {
      if (method === 'setting.get') return { value: mockState.settings.get(String(params.key)) ?? null }
      if (method === 'project.list') return [{ id: 1, path: 'D:/repo', name: 'repo', created_at: 1 }]
      if (method === 'orch.list') return mockState.orches
      if (method === 'session.history' && params.orchestrator_id === 42) {
        return {
          items: [{ item_id: 'item-1', seq: 1, kind: 'user', text: 'hello' }],
          state: 'working',
          models: [],
          current_model: 'gemini-4',
          effort_values: [],
          current_effort: null
        }
      }
      return null
    })

    const runtime = createTauriRuntimeApi()
    const frames: unknown[] = []
    const sub = await runtime.subscribe(
      { method: 'agentSession.subscribeStatus', params: {} },
      (resp) => {
        if (resp.ok) frames.push(resp.result)
      }
    )

    expect(frames[0]).toMatchObject({
      type: 'snapshot',
      sessions: [
        {
          sessionId: UUID,
          workspaceId: `1::${WORKTREE_PATH}`,
          agent: 'antigravity',
          status: 'working',
          hostExecutionOwned: true,
          hostExecutionPhase: 'ready',
          latestPrompt: 'hello',
          model: 'gemini-4',
          runtimePermission: null
        }
      ]
    })

    for (const cb of mockState.eventListeners.get('session_state') ?? []) {
      cb({ orchestrator_id: 42, state: 'working' })
      cb({ orchestrator_id: 42, state: 'blocked' })
      cb({ orchestrator_id: 42, state: 'idle' })
      cb({ orchestrator_id: 42, state: 'exited' })
    }

    expect(frames[1]).toMatchObject({
      type: 'status',
      session: {
        sessionId: UUID,
        status: 'working',
        hostExecutionOwned: true,
        hostExecutionPhase: 'ready'
      }
    })
    expect(frames[2]).toMatchObject({
      type: 'status',
      session: {
        sessionId: UUID,
        status: 'attention',
        hostExecutionOwned: true,
        hostExecutionPhase: 'ready'
      }
    })
    expect(frames[3]).toMatchObject({
      type: 'status',
      session: { sessionId: UUID, status: 'idle' }
    })
    expect(frames[4]).toMatchObject({
      type: 'status',
      session: { sessionId: UUID, status: 'idle' }
    })
    sub.unsubscribe()
  })

  it('reads reverse alias setting when memory cache is empty during live session_state', async () => {
    mockState.settings.set('agent_session.orch_alias.42', UUID)
    mockState.orches = []
    const runtime = createTauriRuntimeApi()
    const frames: unknown[] = []
    const sub = await runtime.subscribe(
      { method: 'agentSession.subscribeStatus', params: {} },
      (resp) => {
        if (resp.ok) frames.push(resp.result)
      }
    )

    expect(frames[0]).toEqual({ type: 'snapshot', sessions: [] })
    for (const cb of mockState.eventListeners.get('session_state') ?? []) {
      cb({ orchestrator_id: 42, state: 'working' })
    }
    await vi.waitFor(() => expect(frames).toHaveLength(2))
    expect(frames[1]).toMatchObject({
      type: 'status',
      session: { sessionId: UUID, status: 'working', hostExecutionOwned: true }
    })
    sub.unsubscribe()
  })

  it('rejects missing alias and non-chat orch with ownership_unknown', async () => {
    const runtime = createTauriRuntimeApi()
    const missingHist = await runtime.call({ method: 'agentSession.history', params: { sessionId: UUID } })
    expect(missingHist).toMatchObject({ ok: false, error: { code: 'agent_session_ownership_unknown' } })

    const missingSubErrs: unknown[] = []
    const sub = await runtime.subscribe(
      { method: 'agentSession.subscribe', params: { sessionId: UUID } },
      (resp) => missingSubErrs.push(resp)
    )
    await Promise.resolve()
    expect(missingSubErrs[0]).toMatchObject({ ok: false, error: { code: 'agent_session_ownership_unknown' } })
    sub.unsubscribe()

    mockState.settings.set(`agent_session.alias.${UUID}`, 42)
    mockState.orches = [{ id: 42, project_id: 1, worktree_path: WORKTREE_PATH, agent: 'agy', open_in: 'terminal' }]
    const nonChatHist = await runtime.call({ method: 'agentSession.history', params: { sessionId: UUID } })
    expect(nonChatHist).toMatchObject({ ok: false, error: { code: 'agent_session_ownership_unknown' } })
  })

  it('rejects illegal sessionId characters or length without calling core', async () => {
    const runtime = createTauriRuntimeApi()
    for (const badId of ['../bad', 'bad id', 'bad_id', 'a'.repeat(65)]) {
      mockState.coreCall.mockClear()
      const hist = await runtime.call({ method: 'agentSession.history', params: { sessionId: badId } })
      expect(hist).toMatchObject({ ok: false, error: { code: 'agent_session_ownership_unknown' } })

      const send = await runtime.call({
        method: 'agentSession.send',
        params: { envelope: envelope(badId), body: { kind: 'message', role: 'user', blocks: [{ type: 'text', text: 'x' }] } }
      })
      expect(send.ok && send.result).toMatchObject({
        ok: false,
        refusal: { code: 'agent_session_ownership_unknown' }
      })

      const subErrs: unknown[] = []
      const sub = await runtime.subscribe(
        { method: 'agentSession.subscribeStatus', params: { sessionId: badId } },
        (resp) => subErrs.push(resp)
      )
      await Promise.resolve()
      expect(subErrs[0]).toMatchObject({ ok: false, error: { code: 'agent_session_ownership_unknown' } })
      sub.unsubscribe()
      expect(mockState.coreCall).not.toHaveBeenCalled()
    }
  })
})
