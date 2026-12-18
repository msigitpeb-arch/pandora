import type {
  AgentSessionCancelResult,
  AgentSessionMutationResult,
  AgentSessionPromptResult
} from '../../../../shared/agent-session/agent-session-wire'
import { refuse } from '../../../../shared/agent-session/failures/agent-session-wire-refusals'
import type { RuntimeRpcResponse } from '../../../../shared/remote-runtime/rpc/runtime-rpc-envelope'
import { coreCall } from '../core/core-client'
import { errorMessage, isRecord, okAgentSessionRpc, readNonEmptyString } from './capabilities'
import { epochForOrch, type CoreSessionHistory } from './core-types'
import {
  type CorePermissionMeta,
  ensureItemRevision,
  getOrchSequence,
  getPermissionItem,
  markPermissionResolved,
  nextItemRevision,
  recordPermissionItem,
  resolveOrchId
} from './session-registry'

function readSessionId(record: Record<string, unknown>): string | undefined {
  const env = isRecord(record.envelope) ? record.envelope : undefined
  return env ? readNonEmptyString(env, 'sessionId') : readNonEmptyString(record, 'sessionId')
}

function unknownSessionRefusal<T>(): AgentSessionMutationResult<T> {
  return {
    ok: false,
    refusal: refuse(
      'agent_session_ownership_unknown',
      { reason: 'recordMissing', ownerVerdict: 'exited' },
      'Session not found.'
    )
  }
}

function mutationOk<T>(orchId: number, value: T): AgentSessionMutationResult<T> {
  return {
    ok: true,
    replayed: false,
    fence: 1,
    cursor: { epoch: epochForOrch(orchId), sequence: getOrchSequence(orchId) },
    value
  }
}

export async function handleAgentSessionCancel(
  params: unknown
): Promise<RuntimeRpcResponse<AgentSessionMutationResult<AgentSessionCancelResult>>> {
  const record = isRecord(params) ? params : {}
  const sessionId = readSessionId(record)
  const turnId = readNonEmptyString(record, 'turnId')
  const orchId = sessionId ? await resolveOrchId(sessionId) : null
  if (!sessionId || orchId === null) {
    return okAgentSessionRpc('tauri-agent-session-cancel', unknownSessionRefusal())
  }
  try {
    await coreCall('session.cancel', { orchestrator_id: orchId })
    return okAgentSessionRpc(
      'tauri-agent-session-cancel',
      mutationOk(orchId, { ...(turnId ? { turnId } : {}), cancelled: true })
    )
  } catch (error) {
    return okAgentSessionRpc('tauri-agent-session-cancel', {
      ok: false,
      refusal: refuse(
        'agent_session_operation_invalid',
        { reason: 'stopFailed', ownerVerdict: 'exited' },
        errorMessage(error)
      )
    })
  }
}

async function resolvePermissionMeta(
  orchId: number,
  itemId: string
): Promise<CorePermissionMeta | null> {
  const cached = getPermissionItem(orchId, itemId)
  if (cached) return cached
  const hist = await coreCall<CoreSessionHistory>('session.history', { orchestrator_id: orchId })
  for (const item of hist.items) {
    if (item.kind === 'permission') recordPermissionItem(orchId, item)
  }
  return getPermissionItem(orchId, itemId)
}

function respondRefusal(
  result: AgentSessionMutationResult<AgentSessionPromptResult>
): RuntimeRpcResponse<AgentSessionMutationResult<AgentSessionPromptResult>> {
  return okAgentSessionRpc('tauri-agent-session-respond', result)
}

function validatePendingApproval(
  orchId: number,
  itemId: string,
  perm: CorePermissionMeta | null,
  optionId: string
): AgentSessionMutationResult<AgentSessionPromptResult> | null {
  if (!perm) {
    return {
      ok: false,
      refusal: refuse('agent_session_operation_invalid', { reason: 'promptGone' }, 'Approval prompt not found.')
    }
  }
  if (perm.status !== 'pending') {
    return {
      ok: false,
      refusal: refuse(
        'agent_session_already_resolved',
        {
          reason: 'promptAlreadyResolved',
          currentRevision: ensureItemRevision(orchId, itemId),
          resolution: {
            state: 'resolved',
            selectedOptionId: perm.chosen ?? optionId,
            resolvedBy: 'local',
            resolvedAt: Date.now()
          }
        },
        'Approval prompt already resolved.'
      )
    }
  }
  if (!perm.options.some((opt) => opt.id === optionId)) {
    return {
      ok: false,
      refusal: refuse('agent_session_operation_invalid', { reason: 'optionRejected' }, 'Unknown approval option.')
    }
  }
  return null
}

export async function handleAgentSessionRespondToApproval(
  params: unknown
): Promise<RuntimeRpcResponse<AgentSessionMutationResult<AgentSessionPromptResult>>> {
  const record = isRecord(params) ? params : {}
  const sessionId = readSessionId(record)
  const itemId = readNonEmptyString(record, 'itemId')
  const optionId = readNonEmptyString(record, 'optionId')
  const orchId = sessionId ? await resolveOrchId(sessionId) : null
  if (!sessionId || orchId === null) return respondRefusal(unknownSessionRefusal())
  if (!itemId || !optionId) {
    return respondRefusal({
      ok: false,
      refusal: refuse('agent_session_operation_invalid', { reason: 'requestMalformed' }, 'Missing approval fields.')
    })
  }
  try {
    const perm = await resolvePermissionMeta(orchId, itemId)
    const invalid = validatePendingApproval(orchId, itemId, perm, optionId)
    if (invalid || !perm) return respondRefusal(invalid ?? unknownSessionRefusal())
    await coreCall('session.permission', {
      orchestrator_id: orchId,
      request_id: perm.requestId,
      option_id: optionId
    })
    markPermissionResolved(orchId, itemId, optionId)
    const revision = nextItemRevision(orchId, itemId)
    return respondRefusal(
      mutationOk(orchId, {
        itemId,
        revision,
        resolution: { state: 'resolved', selectedOptionId: optionId, resolvedBy: 'local', resolvedAt: Date.now() }
      })
    )
  } catch (error) {
    return respondRefusal({
      ok: false,
      refusal: refuse('agent_session_operation_invalid', { reason: 'providerRejected' }, errorMessage(error))
    })
  }
}

// Keep-alive lease is a no-op because pandora-core owns live session lifetimes directly.
export async function handleAgentSessionHold(): Promise<RuntimeRpcResponse<{ held: boolean }>> {
  return okAgentSessionRpc('tauri-agent-session-hold', { held: true })
}

export async function handleAgentSessionRelease(): Promise<RuntimeRpcResponse<{ released: boolean }>> {
  return okAgentSessionRpc('tauri-agent-session-release', { released: true })
}
