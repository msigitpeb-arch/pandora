import type {
  AgentSessionMutationResult,
  AgentSessionOptionChoice,
  AgentSessionOptionResult
} from '../../../../shared/agent-session/agent-session-wire'
import { refuse } from '../../../../shared/agent-session/failures/agent-session-wire-refusals'
import type { AgentSessionModelOption } from '../../../../shared/agent-session/options/model-catalog/agent-session-model-option'
import type { AgentSessionOptionsResult } from '../../../../shared/agent-session/options/protocol/agent-session-options-result'
import type { RuntimeRpcResponse } from '../../../../shared/remote-runtime/rpc/runtime-rpc-envelope'
import { claudeListedModelLabel } from '../../../../shared/agent-session/options/model-catalog/claude-model-list-probe'
import { coreCall } from '../core/core-client'
import {
  errAgentSessionRpc,
  errorMessage,
  isRecord,
  okAgentSessionRpc,
  readNonEmptyString,
  supportsImagePrompts
} from './capabilities'
import { epochForOrch, type CoreSessionHistory } from './core-types'
import { getOrchSequence, getSessionMeta, resolveOrchId } from './session-registry'

// The CLI reports the resolved id (claude-opus-5) while its list names the alias "Opus 5".
function resolveListedModelId(hist: CoreSessionHistory): string | undefined {
  const current = hist.current_model ?? undefined
  if (!current || (hist.models ?? []).some((model) => model.id === current)) return current
  const label = claudeListedModelLabel(current)
  return (hist.models ?? []).find((model) => model.name === label)?.id ?? current
}

export function buildOptionsResult(
  hist: CoreSessionHistory,
  agent?: string
): AgentSessionOptionsResult {
  const efforts: AgentSessionOptionChoice[] = (hist.effort_values ?? []).map((effort) => ({
    value: effort.id,
    label: effort.name || effort.id
  }))
  const defaultEffort = hist.current_effort ?? efforts[0]?.value
  const resolvedCurrentId = resolveListedModelId(hist)
  const listedCurrent = (hist.models ?? []).find((model) => model.id === resolvedCurrentId)
  const currentId = listedCurrent?.unavailable ? undefined : resolvedCurrentId
  const models: AgentSessionModelOption[] = (hist.models ?? []).map((model) => ({
    id: model.id,
    label: model.name || model.id,
    isDefault: currentId ? model.id === currentId : false,
    ...(defaultEffort ? { defaultEffort } : {}),
    ...(model.unavailable ? { unavailableReason: model.unavailable } : {}),
    efforts
  }))
  if (currentId && !models.some((model) => model.id === currentId)) {
    models.unshift({
      id: currentId,
      label: claudeListedModelLabel(currentId),
      isDefault: true,
      ...(defaultEffort ? { defaultEffort } : {}),
      efforts
    })
  }
  return {
    models,
    listedModelIds: models.map((model) => model.id),
    current: {
      ...(currentId ? { model: currentId } : {}),
      ...(hist.current_effort ? { effort: hist.current_effort } : {})
    },
    conversationCommands: ['clear'],
    steering: 'queue',
    forkSupport: 'unsupported',
    rewind: { supported: false, reason: 'unsupported' },
    acceptsImages: supportsImagePrompts(agent)
  }
}

export async function handleAgentSessionOptions(
  params: unknown
): Promise<RuntimeRpcResponse<AgentSessionOptionsResult>> {
  const record = isRecord(params) ? params : {}
  const sessionId = readNonEmptyString(record, 'sessionId')
  const orchId = sessionId ? await resolveOrchId(sessionId) : null
  if (!sessionId || orchId === null) {
    return errAgentSessionRpc(
      'tauri-agent-session-options',
      'agent_session_ownership_unknown',
      'Session not found.'
    )
  }
  try {
    const hist = await coreCall<CoreSessionHistory>('session.history', { orchestrator_id: orchId })
    return okAgentSessionRpc(
      'tauri-agent-session-options',
      buildOptionsResult(hist, getSessionMeta(orchId)?.agent)
    )
  } catch (error) {
    return errAgentSessionRpc('tauri-agent-session-options', 'unavailable', errorMessage(error))
  }
}

function setOptionRefusal(
  result: AgentSessionMutationResult<AgentSessionOptionResult>
): RuntimeRpcResponse<AgentSessionMutationResult<AgentSessionOptionResult>> {
  return okAgentSessionRpc('tauri-agent-session-set-option', result)
}

export async function handleAgentSessionSetOption(
  params: unknown
): Promise<RuntimeRpcResponse<AgentSessionMutationResult<AgentSessionOptionResult>>> {
  const record = isRecord(params) ? params : {}
  const env = isRecord(record.envelope) ? record.envelope : undefined
  const sessionId = env ? readNonEmptyString(env, 'sessionId') : readNonEmptyString(record, 'sessionId')
  const key = readNonEmptyString(record, 'key')
  const value = readNonEmptyString(record, 'value')
  const orchId = sessionId ? await resolveOrchId(sessionId) : null
  if (!sessionId || orchId === null) {
    return setOptionRefusal({
      ok: false,
      refusal: refuse(
        'agent_session_ownership_unknown',
        { reason: 'recordMissing', ownerVerdict: 'exited' },
        'Session not found.'
      )
    })
  }
  if ((key !== 'model' && key !== 'effort') || !value) {
    return setOptionRefusal({
      ok: false,
      refusal: refuse(
        'agent_session_operation_invalid',
        { reason: 'optionRejected' },
        'Unsupported session option.'
      )
    })
  }
  try {
    await coreCall(
      'session.set_model',
      key === 'model' ? { orchestrator_id: orchId, model: value } : { orchestrator_id: orchId, effort: value }
    )
    return okAgentSessionRpc('tauri-agent-session-set-option', {
      ok: true,
      replayed: false,
      fence: 1,
      cursor: { epoch: epochForOrch(orchId), sequence: getOrchSequence(orchId) },
      value: { key, value, options: { [key]: value } }
    })
  } catch (error) {
    return setOptionRefusal({
      ok: false,
      refusal: refuse(
        'agent_session_operation_invalid',
        { reason: 'optionRejected' },
        errorMessage(error)
      )
    })
  }
}
