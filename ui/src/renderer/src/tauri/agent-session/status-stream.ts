import type { RuntimeEnvironmentSubscriptionHandle } from '../../../../preload/api/runtime/runtime-api'
import type { AgentJournalTurnOutcome } from '../../../../shared/agent-status/lifecycle/agent-turn-outcome'
import type { AgentSessionStatusSummary } from '../../../../shared/agent-session/agent-session-wire'
import type { AgentSessionTurnCompletionEvent } from '../../../../shared/agent-session/view/agent-session-turn-completion-wire'
import type { RuntimeRpcResponse } from '../../../../shared/remote-runtime/rpc/runtime-rpc-envelope'
import { noopUnsubscribe } from '../../web/preload-api/web-storage'
import { coreCall, onCoreEvent } from '../core/core-client'
import { errAgentSessionRpc, isRecord, okAgentSessionRpc, readNonEmptyString } from './capabilities'
import type { CoreSessionHistory, CoreSessionState } from './core-types'
import {
  buildOrchMeta,
  getCachedAliasSessionId,
  getSessionMeta,
  hasSessionMeta,
  listChatOrches,
  readPersistedOrchAlias,
  registerSession,
  resolveAliasSessionId,
  resolveOrchId
} from './session-registry'

type SubscribeCallback = (response: RuntimeRpcResponse<unknown>) => void

async function readFilterOrchId(
  params: unknown
): Promise<{ hasFilter: boolean; orchId: number | null; invalidSession: boolean }> {
  if (!isRecord(params)) return { hasFilter: false, orchId: null, invalidSession: false }
  if (typeof params.sessionId === 'string') {
    const sessionId = readNonEmptyString(params, 'sessionId')
    const orchId = sessionId ? await resolveOrchId(sessionId) : null
    return { hasFilter: true, orchId, invalidSession: orchId === null }
  }
  if (typeof params.orchestrator_id === 'number') {
    return { hasFilter: true, orchId: params.orchestrator_id, invalidSession: false }
  }
  return { hasFilter: false, orchId: null, invalidSession: false }
}

function unknownSessionSubscription(
  id: string,
  callback: SubscribeCallback
): RuntimeEnvironmentSubscriptionHandle {
  queueMicrotask(() => {
    callback(errAgentSessionRpc(id, 'agent_session_ownership_unknown', 'Session not found.'))
  })
  return { unsubscribe: noopUnsubscribe, sendBinary: () => {} }
}

function mapCoreState(state: string): AgentSessionStatusSummary['status'] {
  if (state === 'working' || state === 'starting') return 'working'
  if (state === 'blocked') return 'attention'
  return 'idle'
}

function latestPromptFromHistory(hist?: CoreSessionHistory): string {
  if (!hist) return ''
  for (let i = hist.items.length - 1; i >= 0; i -= 1) {
    const item = hist.items[i]
    if (item?.kind === 'user') return item.text
  }
  return ''
}

function pendingApprovalFromHistory(
  hist?: CoreSessionHistory
): AgentSessionStatusSummary['awaitsApproval'] | undefined {
  if (!hist || hist.state !== 'blocked') return undefined
  const pending = hist.items.find(
    (item): item is Extract<CoreSessionHistory['items'][number], { kind: 'permission' }> =>
      item.kind === 'permission' && item.status === 'pending'
  )
  return pending ? { tool: pending.title } : undefined
}

function buildStatusSummary(
  sessionId: string,
  orchId: number,
  state: CoreSessionState,
  hist?: CoreSessionHistory
): AgentSessionStatusSummary {
  const meta = getSessionMeta(orchId)
  const owned = state === 'working' || state === 'starting' || state === 'blocked'
  const hostExecutionPhase = state === 'starting' ? 'starting' : 'ready'
  const awaitsApproval = pendingApprovalFromHistory(hist)
  return {
    sessionId,
    workspaceId: meta?.workspaceId ?? '',
    agent: (meta?.agent ?? 'antigravity') as AgentSessionStatusSummary['agent'],
    status: mapCoreState(state),
    ...(owned ? { hostExecutionOwned: true as const, hostExecutionPhase } : {}),
    latestPrompt: latestPromptFromHistory(hist),
    ...(hist?.current_model ?? meta?.model ? { model: hist?.current_model ?? meta?.model } : {}),
    ...(hist?.current_effort ?? meta?.effort
      ? { effort: hist?.current_effort ?? meta?.effort }
      : {}),
    ...(awaitsApproval ? { awaitsApproval } : {}),
    runtimePermission: null,
    updatedAt: Date.now()
  }
}

function withResolvedSessionId(orchId: number, emitWithId: (sessionId: string) => void): void {
  const cached = getCachedAliasSessionId(orchId)
  if (cached) {
    emitWithId(cached)
    return
  }
  if (hasSessionMeta(orchId)) {
    emitWithId(String(orchId))
    return
  }
  void resolveAliasSessionId(orchId).then(emitWithId)
}

async function buildStatusSnapshot(filter: {
  hasFilter: boolean
  orchId: number | null
}): Promise<AgentSessionStatusSummary[]> {
  const orches = await listChatOrches()
  const matched = filter.hasFilter ? orches.filter((orch) => orch.id === filter.orchId) : orches
  const sessions: AgentSessionStatusSummary[] = []
  for (const orch of matched) {
    const alias = getCachedAliasSessionId(orch.id) ?? (await readPersistedOrchAlias(orch.id))
    if (!alias) continue
    registerSession(orch.id, alias, buildOrchMeta(orch))
    try {
      const hist = await coreCall<CoreSessionHistory>('session.history', {
        orchestrator_id: orch.id
      })
      if (hist && typeof hist.state === 'string') {
        sessions.push(buildStatusSummary(alias, orch.id, hist.state, hist))
      }
    } catch {
      // Skip orchestrators whose history cannot be read yet.
    }
  }
  return sessions
}

function flushPendingStates(
  pending: Array<{ orchId: number; state: CoreSessionState }>,
  isClosed: () => boolean,
  emitStatus: (orchId: number, state: CoreSessionState) => void
): void {
  for (const ev of pending.splice(0)) {
    if (isClosed()) break
    emitStatus(ev.orchId, ev.state)
  }
}

export async function subscribeAgentSessionStatus(
  params: unknown,
  callback: SubscribeCallback
): Promise<RuntimeEnvironmentSubscriptionHandle> {
  const filter = await readFilterOrchId(params)
  if (filter.invalidSession) return unknownSessionSubscription('tauri-agent-session-status', callback)
  let closed = false
  let snapshotSent = false
  const pending: Array<{ orchId: number; state: CoreSessionState }> = []
  const emitStatus = (orchId: number, state: CoreSessionState): void => {
    withResolvedSessionId(orchId, (sessionId) => {
      if (!closed) {
        callback(okAgentSessionRpc('tauri-agent-session-status', {
          type: 'status',
          session: buildStatusSummary(sessionId, orchId, state)
        }))
      }
    })
  }
  const unsubState = onCoreEvent('session_state', (data) => {
    if (closed || typeof data.orchestrator_id !== 'number' || typeof data.state !== 'string') return
    if (filter.hasFilter && data.orchestrator_id !== filter.orchId) return
    const nextState = data.state as CoreSessionState
    if (!snapshotSent) pending.push({ orchId: data.orchestrator_id, state: nextState })
    else emitStatus(data.orchestrator_id, nextState)
  })
  const sessions = await buildStatusSnapshot(filter)
  if (!closed) {
    callback(okAgentSessionRpc('tauri-agent-session-status', { type: 'snapshot', sessions }))
    snapshotSent = true
    flushPendingStates(pending, () => closed, emitStatus)
  }
  return {
    unsubscribe: () => {
      if (!closed) {
        closed = true
        unsubState()
      }
    },
    sendBinary: () => {}
  }
}

function mapStopReasonOutcome(reason: unknown): AgentJournalTurnOutcome {
  const normalized = typeof reason === 'string' ? reason.toLowerCase() : ''
  if (
    normalized === 'cancelled' ||
    normalized === 'canceled' ||
    normalized === 'interrupted' ||
    normalized === 'abort' ||
    normalized === 'aborted'
  ) {
    return 'cancellation'
  }
  if (
    normalized === 'error' ||
    normalized === 'failed' ||
    normalized === 'failure' ||
    normalized === 'max_tokens' ||
    normalized === 'refusal'
  ) {
    return 'failure'
  }
  return normalized === 'superseded' ? 'superseded' : 'success'
}

function emitTurnCompletion(
  callback: SubscribeCallback,
  isClosed: () => boolean,
  orchId: number,
  turnId: string,
  stopReason: unknown
): void {
  withResolvedSessionId(orchId, (sessionId) => {
    if (isClosed()) return
    const meta = getSessionMeta(orchId)
    const event: AgentSessionTurnCompletionEvent = {
      type: 'completion',
      completion: {
        scope: {
          executionHostId: 'local',
          wslDistro: null,
          workspaceId: meta?.workspaceId ?? '',
          workspaceKind: 'git-worktree'
        },
        sessionId,
        turnId,
        outcome: mapStopReasonOutcome(stopReason),
        completedAt: Date.now()
      }
    }
    callback(okAgentSessionRpc('tauri-agent-session-turn-completion', event))
  })
}

export async function subscribeAgentSessionTurnCompletions(
  params: unknown,
  callback: SubscribeCallback
): Promise<RuntimeEnvironmentSubscriptionHandle> {
  const filter = await readFilterOrchId(params)
  if (filter.invalidSession) {
    return unknownSessionSubscription('tauri-agent-session-turn-completion', callback)
  }
  let closed = false
  const unsubItem = onCoreEvent('session_item', (data) => {
    if (closed || typeof data.orchestrator_id !== 'number' || !isRecord(data.item)) return
    const orchId = data.orchestrator_id
    if (filter.hasFilter && orchId !== filter.orchId) return
    if (data.item.kind !== 'turn_end') return
    const turnId = readNonEmptyString(data.item, 'item_id')
    if (turnId) emitTurnCompletion(callback, () => closed, orchId, turnId, data.item.stop_reason)
  })
  return {
    unsubscribe: () => {
      if (!closed) {
        closed = true
        unsubItem()
      }
    },
    sendBinary: () => {}
  }
}
