import type { RuntimeEnvironmentSubscriptionHandle } from '../../../../preload/api/runtime/runtime-api'
import type { AgentSessionSubscribeEvent } from '../../../../shared/agent-session/agent-session-wire'
import type { RuntimeRpcResponse } from '../../../../shared/remote-runtime/rpc/runtime-rpc-envelope'
import { noopUnsubscribe } from '../../web/preload-api/web-storage'
import { coreCall, onCoreEvent, onCoreReconnect } from '../core/core-client'
import {
  errAgentSessionRpc,
  errorMessage,
  isRecord,
  okAgentSessionRpc,
  readNonEmptyString
} from './capabilities'
import {
  epochForOrch,
  isWorkingSessionState,
  type CoreSessionHistory,
  type CoreSessionItem,
  type CoreSessionState
} from './core-types'
import { buildHistoryPage } from './history'
import { mapSessionItem } from './item-mapping'
import {
  getOrchSequence,
  nextItemRevision,
  noteOrchSequence,
  recordPermissionItem,
  resolveOrchId
} from './session-registry'

type SubscribeCallback = (response: RuntimeRpcResponse<unknown>) => void
type PendingCoreEvent =
  | { kind: 'item'; item: CoreSessionItem; observedAt: number }
  | { kind: 'state'; state: CoreSessionState }

type StreamState = {
  closed: boolean
  snapshotSent: boolean
  currentWorking: boolean
  pending: PendingCoreEvent[]
}

function isCoreItemPayload(
  data: Record<string, unknown>,
  orchId: number
): data is { orchestrator_id: number; item: CoreSessionItem } {
  return (
    data.orchestrator_id === orchId &&
    isRecord(data.item) &&
    typeof data.item.item_id === 'string' &&
    typeof data.item.seq === 'number' &&
    typeof data.item.kind === 'string'
  )
}

function isCoreStatePayload(
  data: Record<string, unknown>,
  orchId: number
): data is { orchestrator_id: number; state: CoreSessionState } {
  return data.orchestrator_id === orchId && typeof data.state === 'string'
}

function createEmitter(
  sessionId: string,
  orchId: number,
  state: StreamState,
  callback: SubscribeCallback
) {
  const epoch = epochForOrch(orchId)
  const emit = (event: AgentSessionSubscribeEvent): void => {
    if (!state.closed) callback(okAgentSessionRpc('tauri-agent-session-subscribe', event))
  }
  const emitItem = (item: CoreSessionItem, observedAt: number): void => {
    const seq = noteOrchSequence(orchId, item.seq)
    if (item.kind === 'permission') {
      recordPermissionItem(orchId, item)
    }
    const rendered = mapSessionItem(item, nextItemRevision(orchId, item.item_id), observedAt)
    emit({
      type: 'batch',
      sessionId,
      fence: 1,
      working: state.currentWorking,
      batch: {
        cursor: { epoch, sequence: seq },
        items: [rendered],
        removedItemIds: [],
        submissions: []
      }
    })
  }
  const emitState = (nextState: CoreSessionState): void => {
    state.currentWorking = isWorkingSessionState(nextState)
    emit({
      type: 'batch',
      sessionId,
      fence: 1,
      working: state.currentWorking,
      batch: {
        cursor: { epoch, sequence: getOrchSequence(orchId) },
        items: [],
        removedItemIds: [],
        submissions: []
      }
    })
  }
  return { emit, emitItem, emitState }
}

function attachCoreListeners(
  sessionId: string,
  orchId: number,
  state: StreamState,
  emitter: ReturnType<typeof createEmitter>
): () => void {
  const unsubItem = onCoreEvent('session_item', (data) => {
    if (state.closed || !isCoreItemPayload(data, orchId)) return
    if (!state.snapshotSent) {
      state.pending.push({ kind: 'item', item: data.item, observedAt: Date.now() })
      return
    }
    emitter.emitItem(data.item, Date.now())
  })
  const unsubState = onCoreEvent('session_state', (data) => {
    if (state.closed || !isCoreStatePayload(data, orchId)) return
    if (!state.snapshotSent) {
      state.pending.push({ kind: 'state', state: data.state })
      return
    }
    emitter.emitState(data.state)
  })
  const unsubReconnect = onCoreReconnect(() => {
    if (state.closed) return
    void coreCall<CoreSessionHistory>('session.history', { orchestrator_id: orchId })
      .then((hist) => {
        if (state.closed) return
        state.currentWorking = isWorkingSessionState(hist.state)
        const page = buildHistoryPage(sessionId, orchId, hist)
        emitter.emit({ type: 'reset', sessionId, reset: 'epoch_changed', page, fence: 1 })
      })
      .catch(() => {})
  })
  return () => {
    if (state.closed) return
    state.closed = true
    unsubItem()
    unsubState()
    unsubReconnect()
  }
}

export async function subscribeAgentSession(
  params: unknown,
  callback: SubscribeCallback
): Promise<RuntimeEnvironmentSubscriptionHandle> {
  const record = isRecord(params) ? params : {}
  const sessionId = readNonEmptyString(record, 'sessionId')
  const orchId = sessionId ? await resolveOrchId(sessionId) : null
  if (!sessionId || orchId === null) {
    queueMicrotask(() => {
      callback(
        errAgentSessionRpc(
          'tauri-agent-session-subscribe',
          'agent_session_ownership_unknown',
          'Session not found.'
        )
      )
    })
    return { unsubscribe: noopUnsubscribe, sendBinary: () => {} }
  }
  const state: StreamState = { closed: false, snapshotSent: false, currentWorking: false, pending: [] }
  const emitter = createEmitter(sessionId, orchId, state, callback)
  const unsubscribe = attachCoreListeners(sessionId, orchId, state, emitter)

  try {
    const hist = await coreCall<CoreSessionHistory>('session.history', { orchestrator_id: orchId })
    if (state.closed) return { unsubscribe, sendBinary: () => {} }
    state.currentWorking = isWorkingSessionState(hist.state)
    const page = buildHistoryPage(sessionId, orchId, hist)
    emitter.emit({ type: 'snapshot', sessionId, page, fence: 1 })
    state.snapshotSent = true
    for (const ev of state.pending.splice(0)) {
      if (state.closed) break
      if (ev.kind === 'item') emitter.emitItem(ev.item, ev.observedAt)
      else emitter.emitState(ev.state)
    }
  } catch (error) {
    if (!state.closed) {
      callback(
        errAgentSessionRpc('tauri-agent-session-subscribe', 'unavailable', errorMessage(error))
      )
    }
  }
  return { unsubscribe, sendBinary: () => {} }
}
