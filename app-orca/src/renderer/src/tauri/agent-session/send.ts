import type {
  AgentSessionMutationResult,
  AgentSessionSendResult
} from '../../../../shared/agent-session/agent-session-wire'
import { refuse } from '../../../../shared/agent-session/failures/agent-session-wire-refusals'
import type { AgentJournalSubmission } from '../../../../shared/agent-session/journal/agent-session-journal-types'
import type { RuntimeRpcResponse } from '../../../../shared/remote-runtime/rpc/runtime-rpc-envelope'
import { coreCall } from '../core/core-client'
import { errorMessage, isRecord, okAgentSessionRpc, readNonEmptyString } from './capabilities'
import { epochForOrch, parseItemSeq } from './core-types'
import { getOrchSequence, noteOrchSequence, resolveOrchId } from './session-registry'
import { applyTargetSelectionBeforeSend } from './target-selection'

const BUSY_ERROR_RE = /busy|turnactive|still working|in progress/i

type SendReply = RuntimeRpcResponse<AgentSessionMutationResult<AgentSessionSendResult>>

function sendFailure(result: AgentSessionMutationResult<AgentSessionSendResult>): SendReply {
  return okAgentSessionRpc('tauri-agent-session-send', result)
}

function validateAndExtractText(
  body: unknown
): { ok: true; text: string } | { ok: false; message: string } {
  if (!isRecord(body) || !Array.isArray(body.blocks) || body.blocks.length === 0) {
    return { ok: false, message: 'Message must contain at least one text block.' }
  }
  if (Array.isArray(body.skills) && body.skills.length > 0) {
    return { ok: false, message: 'Skills are not supported in Pandora chat yet.' }
  }
  const parts: string[] = []
  for (const block of body.blocks) {
    if (!isRecord(block) || block.type !== 'text' || typeof block.text !== 'string') {
      return { ok: false, message: 'Only text message blocks are supported in Pandora chat yet.' }
    }
    parts.push(block.text)
  }
  return { ok: true, text: parts.join('\n') }
}

async function dispatchCoreSend(
  orchId: number,
  text: string,
  clientMessageId: string,
  payloadFingerprint: string
): Promise<SendReply> {
  try {
    const sent = await coreCall<{ item_id: string }>('session.send', {
      orchestrator_id: orchId,
      text,
      client_message_id: clientMessageId
    })
    const seq = noteOrchSequence(
      orchId,
      Math.max(parseItemSeq(sent.item_id), getOrchSequence(orchId))
    )
    const now = Date.now()
    const submission: AgentJournalSubmission = {
      clientMessageId,
      fence: 1,
      payloadFingerprint,
      dispatchState: 'accepted',
      providerItemId: sent.item_id,
      reason: null,
      submittedAt: now,
      resolvedAt: now
    }
    return okAgentSessionRpc('tauri-agent-session-send', {
      ok: true,
      replayed: false,
      fence: 1,
      cursor: { epoch: epochForOrch(orchId), sequence: seq },
      value: { clientMessageId, submission }
    })
  } catch (error) {
    const msg = errorMessage(error)
    const reason = BUSY_ERROR_RE.test(msg) ? 'turnActive' : 'providerRejected'
    return sendFailure({
      ok: false,
      refusal: refuse('agent_session_operation_invalid', { reason }, msg)
    })
  }
}

export async function handleAgentSessionSend(params: unknown): Promise<SendReply> {
  const record = isRecord(params) ? params : {}
  const envelope = isRecord(record.envelope) ? record.envelope : undefined
  const sessionId =
    readNonEmptyString(record, 'sessionId') ??
    (envelope ? readNonEmptyString(envelope, 'sessionId') : undefined)
  const orchId = sessionId ? await resolveOrchId(sessionId) : null
  if (!sessionId || orchId === null) {
    return sendFailure({
      ok: false,
      refusal: refuse(
        'agent_session_ownership_unknown',
        { reason: 'recordMissing' },
        'Session not found.'
      )
    })
  }
  const extracted = validateAndExtractText(record.body)
  if (!extracted.ok) {
    return sendFailure({
      ok: false,
      refusal: refuse('agent_session_operation_invalid', { reason: 'requestMalformed' }, extracted.message)
    })
  }
  const applied = await applyTargetSelectionBeforeSend(orchId, record.targetSelection)
  if (!applied.ok) {
    return sendFailure({
      ok: false,
      refusal: refuse('agent_session_operation_invalid', { reason: applied.reason }, applied.message)
    })
  }
  const clientMessageId =
    readNonEmptyString(record, 'clientMessageId') ??
    (envelope ? readNonEmptyString(envelope, 'clientOperationId') : undefined) ??
    `msg-${Date.now()}`
  const payloadFingerprint =
    (envelope ? readNonEmptyString(envelope, 'payloadFingerprint') : undefined) ?? ''
  return dispatchCoreSend(orchId, extracted.text, clientMessageId, payloadFingerprint)
}
