import type {
  AgentSessionAttachResult,
  AgentSessionMutationResult
} from '../../../../shared/agent-session/agent-session-wire'
import { refuse } from '../../../../shared/agent-session/failures/agent-session-wire-refusals'
import type { AgentJournalSubmission } from '../../../../shared/agent-session/journal/agent-session-journal-types'
import type { RuntimeRpcResponse } from '../../../../shared/remote-runtime/rpc/runtime-rpc-envelope'
import { coreCall } from '../core/core-client'
import { toCoreAgentId, type CoreAgentId } from '../api/tauri-agent-catalog'
import type { CoreOrch } from '../api/worktrees-mapping'
import { errorMessage, isRecord, okAgentSessionRpc, readNonEmptyString } from './capabilities'
import { epochForOrch, parseItemSeq, type CoreSessionHistory } from './core-types'
import { buildHistoryPage } from './history'
import {
  hasSessionMeta,
  isValidSessionId,
  noteOrchSequence,
  persistSessionAlias,
  registerSession,
  resolveOrchByWorktree
} from './session-registry'

type TuiAgent = Parameters<typeof toCoreAgentId>[0]
type CreateReply = RuntimeRpcResponse<AgentSessionMutationResult<AgentSessionAttachResult>>

function createRefusal(result: AgentSessionMutationResult<AgentSessionAttachResult>): CreateReply {
  return okAgentSessionRpc('tauri-agent-session-create', result)
}

function extractFirstMessageText(firstMessage: unknown): {
  clientMessageId: string
  text: string
} | null {
  if (!isRecord(firstMessage)) return null
  const clientMessageId = readNonEmptyString(firstMessage, 'clientMessageId')
  const body = isRecord(firstMessage.body) ? firstMessage.body : null
  if (!clientMessageId || !body || !Array.isArray(body.blocks)) return null
  const text = body.blocks
    .filter(
      (block): block is { type: 'text'; text: string } =>
        isRecord(block) && block.type === 'text' && typeof block.text === 'string'
    )
    .map((block) => block.text)
    .join('\n')
  return { clientMessageId, text }
}

function buildFirstSubmission(
  clientMessageId: string,
  providerItemId: string,
  now: number
): AgentJournalSubmission {
  return {
    clientMessageId,
    fence: 1,
    payloadFingerprint: '',
    dispatchState: 'accepted',
    providerItemId,
    reason: null,
    submittedAt: now,
    resolvedAt: now
  }
}

async function applyOrchChatMode(
  orchId: number,
  coreId: CoreAgentId,
  options: unknown
): Promise<CreateReply | null> {
  const opts = isRecord(options) ? options : undefined
  const model = opts ? readNonEmptyString(opts, 'model') : undefined
  const effort = opts ? readNonEmptyString(opts, 'effort') : undefined
  try {
    await coreCall<CoreOrch>('orch.set_chat', {
      id: orchId,
      agent: coreId,
      ...(model ? { model } : {}),
      ...(effort ? { effort } : {})
    })
    return null
  } catch (error) {
    return createRefusal({
      ok: false,
      refusal: refuse(
        'structured_agent_session_unsupported',
        { reason: 'hostUnsupported', ownerVerdict: 'exited' },
        errorMessage(error)
      )
    })
  }
}

async function sendFirstMessage(
  orchId: number,
  firstMessage: unknown
): Promise<{ submission?: AgentJournalSubmission; errorReply?: CreateReply }> {
  const firstMsg = extractFirstMessageText(firstMessage)
  if (!firstMsg) return {}
  try {
    const sent = await coreCall<{ item_id: string }>('session.send', {
      orchestrator_id: orchId,
      text: firstMsg.text
    })
    noteOrchSequence(orchId, parseItemSeq(sent.item_id))
    return {
      submission: buildFirstSubmission(firstMsg.clientMessageId, sent.item_id, Date.now())
    }
  } catch (error) {
    return {
      errorReply: createRefusal({
        ok: false,
        refusal: refuse(
          'agent_session_operation_invalid',
          { reason: 'providerRejected', ownerVerdict: 'exited' },
          errorMessage(error)
        )
      })
    }
  }
}

function buildAttachReply(
  sessionId: string,
  orchId: number,
  hist: CoreSessionHistory,
  submission?: AgentJournalSubmission
): CreateReply {
  const submissions = submission ? [submission] : []
  const page = buildHistoryPage(sessionId, orchId, hist, Date.now(), submissions)
  return okAgentSessionRpc('tauri-agent-session-create', {
    ok: true,
    replayed: false,
    fence: 1,
    cursor: { epoch: epochForOrch(orchId), sequence: page.window.nextCursor.sequence },
    value: {
      sessionId,
      fence: 1,
      page,
      unconfirmedClientMessageIds: [],
      ...(submission ? { firstMessage: submission } : {})
    }
  })
}

async function saveSessionAlias(
  envelopeSessionId: string | undefined,
  orchId: number
): Promise<CreateReply | null> {
  if (!envelopeSessionId) return null
  try {
    await persistSessionAlias(envelopeSessionId, orchId)
    return null
  } catch (error) {
    return createRefusal({
      ok: false,
      refusal: refuse(
        'agent_session_operation_invalid',
        { reason: 'providerRejected', ownerVerdict: 'exited' },
        errorMessage(error)
      )
    })
  }
}

async function canReuseRootOrch(root: CoreOrch): Promise<boolean> {
  if (hasSessionMeta(root.id)) return false
  if (root.open_in !== 'chat') return true
  try {
    const hist = await coreCall<CoreSessionHistory>('session.history', {
      orchestrator_id: root.id
    })
    return !Array.isArray(hist?.items) || hist.items.length === 0
  } catch {
    return false
  }
}

async function createChildChatOrch(
  root: CoreOrch,
  coreId: CoreAgentId,
  options: unknown
): Promise<{ orch?: CoreOrch; errorReply?: CreateReply }> {
  const opts = isRecord(options) ? options : undefined
  const model = opts ? readNonEmptyString(opts, 'model') : undefined
  const effort = opts ? readNonEmptyString(opts, 'effort') : undefined
  try {
    const orch = await coreCall<CoreOrch>('orch.create', {
      project_id: root.project_id,
      parent_id: root.id,
      agent: coreId,
      open_in: 'chat',
      ...(model ? { model } : {}),
      ...(effort ? { effort } : {})
    })
    return { orch }
  } catch (error) {
    return {
      errorReply: createRefusal({
        ok: false,
        refusal: refuse(
          'structured_agent_session_unsupported',
          { reason: 'hostUnsupported', ownerVerdict: 'exited' },
          errorMessage(error)
        )
      })
    }
  }
}

export async function handleAgentSessionCreate(params: unknown): Promise<CreateReply> {
  const record = isRecord(params) ? params : {}
  const worktree = readNonEmptyString(record, 'worktree')
  const agent = readNonEmptyString(record, 'agent')
  const envelope = isRecord(record.envelope) ? record.envelope : undefined
  const envelopeSessionId = envelope ? readNonEmptyString(envelope, 'sessionId') : undefined
  if (envelopeSessionId && !isValidSessionId(envelopeSessionId)) {
    return createRefusal({
      ok: false,
      refusal: refuse('agent_session_operation_invalid', { reason: 'requestMalformed' }, 'Invalid sessionId.')
    })
  }
  const coreId = agent ? toCoreAgentId(agent as TuiAgent) : null
  if (!worktree || !coreId) {
    return createRefusal({
      ok: false,
      refusal: refuse(
        'structured_agent_session_unsupported',
        { reason: 'hostUnsupported', ownerVerdict: 'exited' },
        'Agent does not support structured chat.'
      )
    })
  }
  const root = await resolveOrchByWorktree(worktree)
  if (!root) {
    return createRefusal({
      ok: false,
      refusal: refuse(
        'agent_session_ownership_unknown',
        { reason: 'recordMissing', ownerVerdict: 'exited' },
        'Worktree is not a Pandora orchestrator.'
      )
    })
  }
  let orch: CoreOrch
  if (await canReuseRootOrch(root)) {
    const setChatError = await applyOrchChatMode(root.id, coreId, record.options)
    if (setChatError) return setChatError
    orch = root
  } else {
    const created = await createChildChatOrch(root, coreId, record.options)
    if (created.errorReply || !created.orch) return created.errorReply!
    orch = created.orch
  }
  const aliasError = await saveSessionAlias(envelopeSessionId, orch.id)
  if (aliasError) return aliasError

  registerSession(orch.id, envelopeSessionId, { workspaceId: worktree, agent })
  const sessionId = String(orch.id)
  const sent = await sendFirstMessage(orch.id, record.firstMessage)
  if (sent.errorReply) return sent.errorReply

  const hist = await coreCall<CoreSessionHistory>('session.history', { orchestrator_id: orch.id })
  return buildAttachReply(sessionId, orch.id, hist, sent.submission)
}
