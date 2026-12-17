import type {
  AgentSessionMutationResult,
  AgentSessionTargetSelectionResult
} from '../../../../shared/agent-session/agent-session-wire'
import { refuse } from '../../../../shared/agent-session/failures/agent-session-wire-refusals'
import { isStructuredAgentSessionTargetSelection } from '../../../../shared/agent-session/lifecycle/provider-switch/agent-session-provider-switch'
import type { StructuredAgentSessionTargetSelection } from '../../../../shared/agent-session/requests/structured-agent-session-send-mutation'
import type { RuntimeRpcResponse } from '../../../../shared/remote-runtime/rpc/runtime-rpc-envelope'
import { toCoreAgentId } from '../api/tauri-agent-catalog'
import { coreCall } from '../core/core-client'
import { errorMessage, isRecord, okAgentSessionRpc, readNonEmptyString } from './capabilities'
import { epochForOrch, type CoreSessionHistory } from './core-types'
import {
  getOrchSequence,
  getSessionMeta,
  getTargetSelection,
  resolveOrchId,
  setTargetSelection,
  updateSessionMeta
} from './session-registry'

const BUSY_ERROR_RE = /masih bekerja|busy|turnactive|still working|in progress/i

type TuiAgent = Parameters<typeof toCoreAgentId>[0]
type TargetReply = RuntimeRpcResponse<AgentSessionMutationResult<AgentSessionTargetSelectionResult>>

function readSessionId(record: Record<string, unknown>): string | undefined {
  const env = isRecord(record.envelope) ? record.envelope : undefined
  return env ? readNonEmptyString(env, 'sessionId') : readNonEmptyString(record, 'sessionId')
}

function targetReply(result: AgentSessionMutationResult<AgentSessionTargetSelectionResult>): TargetReply {
  return okAgentSessionRpc('tauri-agent-session-set-target-selection', result)
}

export async function handleAgentSessionSetTargetSelection(params: unknown): Promise<TargetReply> {
  const record = isRecord(params) ? params : {}
  const sessionId = readSessionId(record)
  const orchId = sessionId ? await resolveOrchId(sessionId) : null
  if (!sessionId || orchId === null) {
    return targetReply({
      ok: false,
      refusal: refuse(
        'agent_session_ownership_unknown',
        { reason: 'recordMissing', ownerVerdict: 'exited' },
        'Session not found.'
      )
    })
  }
  const raw = record.targetSelection
  if (raw === null || raw === undefined) {
    setTargetSelection(orchId, null)
    return targetReply({
      ok: true,
      replayed: false,
      fence: 1,
      cursor: { epoch: epochForOrch(orchId), sequence: getOrchSequence(orchId) },
      value: { stagedTargetSelection: null }
    })
  }
  if (!isStructuredAgentSessionTargetSelection(raw)) {
    return targetReply({
      ok: false,
      refusal: refuse(
        'agent_session_operation_invalid',
        { reason: 'requestMalformed' },
        'Invalid target selection.'
      )
    })
  }
  if (!toCoreAgentId(raw.agent as TuiAgent)) {
    return targetReply({
      ok: false,
      refusal: refuse(
        'structured_agent_session_unsupported',
        { reason: 'hostUnsupported' },
        'Agent does not support structured chat.'
      )
    })
  }
  setTargetSelection(orchId, raw)
  return targetReply({
    ok: true,
    replayed: false,
    fence: 1,
    cursor: { epoch: epochForOrch(orchId), sequence: getOrchSequence(orchId) },
    value: { stagedTargetSelection: raw }
  })
}

export type ApplyTargetResult =
  | { ok: true }
  | { ok: false; reason: 'requestMalformed' | 'turnActive' | 'providerRejected'; message: string }

function resolveTarget(
  orchId: number,
  rawTarget: unknown
): { ok: true; target?: StructuredAgentSessionTargetSelection } | { ok: false; message: string } {
  if (rawTarget === undefined || rawTarget === null) {
    return { ok: true, target: getTargetSelection(orchId) }
  }
  if (!isStructuredAgentSessionTargetSelection(rawTarget)) {
    return { ok: false, message: 'Invalid target selection.' }
  }
  return { ok: true, target: rawTarget }
}

async function applySameAgentOptions(
  orchId: number,
  model?: string,
  effort?: string
): Promise<void> {
  if (!model && !effort) return
  const hist = await coreCall<CoreSessionHistory>('session.history', { orchestrator_id: orchId })
  const modelDiffers = Boolean(model && model !== hist.current_model)
  const effortDiffers = Boolean(effort && effort !== hist.current_effort)
  if (!modelDiffers && !effortDiffers) return
  await coreCall('session.set_model', {
    orchestrator_id: orchId,
    ...(modelDiffers ? { model } : {}),
    ...(effortDiffers ? { effort } : {})
  })
  updateSessionMeta(orchId, {
    ...(modelDiffers ? { model } : {}),
    ...(effortDiffers ? { effort } : {})
  })
}

export async function applyTargetSelectionBeforeSend(
  orchId: number,
  rawTarget: unknown
): Promise<ApplyTargetResult> {
  const resolved = resolveTarget(orchId, rawTarget)
  if (!resolved.ok) return { ok: false, reason: 'requestMalformed', message: resolved.message }
  const target = resolved.target
  if (!target) return { ok: true }
  const targetCore = toCoreAgentId(target.agent as TuiAgent)
  if (!targetCore) {
    return { ok: false, reason: 'providerRejected', message: `Unsupported agent: ${target.agent}` }
  }
  const model = target.options?.model || undefined
  const effort = target.options?.effort || undefined
  const currentAgent = getSessionMeta(orchId)?.agent
  const currentCore = currentAgent ? toCoreAgentId(currentAgent as TuiAgent) : null
  try {
    if (currentCore !== targetCore) {
      await coreCall('session.switch_agent', {
        orchestrator_id: orchId,
        agent: targetCore,
        ...(model ? { model } : {}),
        ...(effort ? { effort } : {})
      })
      updateSessionMeta(orchId, { agent: target.agent, model, effort })
    } else {
      await applySameAgentOptions(orchId, model, effort)
    }
    setTargetSelection(orchId, null)
    return { ok: true }
  } catch (error) {
    const msg = errorMessage(error)
    return { ok: false, reason: BUSY_ERROR_RE.test(msg) ? 'turnActive' : 'providerRejected', message: msg }
  }
}
