import type {
  AgentSessionHistoryPage,
  AgentSessionHistoryResult
} from '../../../../shared/agent-session/agent-session-wire'
import type { AgentJournalSubmission } from '../../../../shared/agent-session/journal/agent-session-journal-types'
import type { RuntimeRpcResponse } from '../../../../shared/remote-runtime/rpc/runtime-rpc-envelope'
import { coreCall } from '../core/core-client'
import {
  errAgentSessionRpc,
  errorMessage,
  isRecord,
  okAgentSessionRpc,
  readNonEmptyString
} from './capabilities'
import { epochForOrch, isWorkingSessionState, type CoreSessionHistory } from './core-types'
import { mapSessionItem } from './item-mapping'
import {
  ensureItemRevision,
  getOrchSequence,
  noteOrchSequence,
  recordPermissionItem,
  resolveOrchId
} from './session-registry'

export function buildHistoryPage(
  sessionId: string,
  orchId: number,
  hist: CoreSessionHistory,
  observedAt: number = Date.now(),
  submissions: AgentJournalSubmission[] = []
): AgentSessionHistoryPage {
  const epoch = epochForOrch(orchId)
  const items = hist.items.map((item) => {
    noteOrchSequence(orchId, item.seq)
    if (item.kind === 'permission') {
      recordPermissionItem(orchId, item)
    }
    return mapSessionItem(item, ensureItemRevision(orchId, item.item_id), observedAt)
  })
  const firstSeq = items[0]?.sequence ?? null
  const lastSeq = items[items.length - 1]?.sequence ?? null
  const nextSeq = lastSeq ?? getOrchSequence(orchId)
  return {
    sessionId,
    epoch,
    fence: 1,
    direction: 'tail',
    items,
    removedItemIds: [],
    submissions,
    window: {
      oldest: firstSeq !== null ? { epoch, sequence: firstSeq } : null,
      newest: lastSeq !== null ? { epoch, sequence: lastSeq } : null,
      nextCursor: { epoch, sequence: nextSeq }
    },
    liveCursor: { epoch, sequence: nextSeq },
    hasOlder: false,
    hasNewer: false,
    working: isWorkingSessionState(hist.state)
  }
}

function emptyBeforePage(sessionId: string, orchId: number): AgentSessionHistoryPage {
  const epoch = epochForOrch(orchId)
  const seq = getOrchSequence(orchId)
  return {
    sessionId,
    epoch,
    fence: 1,
    direction: 'before',
    items: [],
    removedItemIds: [],
    submissions: [],
    window: { oldest: null, newest: null, nextCursor: { epoch, sequence: seq } },
    hasOlder: false,
    hasNewer: false
  }
}

export async function handleAgentSessionHistory(
  params: unknown
): Promise<RuntimeRpcResponse<AgentSessionHistoryResult>> {
  const record = isRecord(params) ? params : {}
  const sessionId = readNonEmptyString(record, 'sessionId')
  const orchId = sessionId ? await resolveOrchId(sessionId) : null
  if (!sessionId || orchId === null) {
    return errAgentSessionRpc(
      'tauri-agent-session-history',
      'agent_session_ownership_unknown',
      'Session not found.'
    )
  }
  if (record.direction === 'before') {
    return okAgentSessionRpc('tauri-agent-session-history', {
      ok: true,
      page: emptyBeforePage(sessionId, orchId)
    })
  }
  try {
    const hist = await coreCall<CoreSessionHistory>('session.history', {
      orchestrator_id: orchId
    })
    return okAgentSessionRpc('tauri-agent-session-history', {
      ok: true,
      page: buildHistoryPage(sessionId, orchId, hist)
    })
  } catch (error) {
    return errAgentSessionRpc(
      'tauri-agent-session-history',
      'unavailable',
      errorMessage(error)
    )
  }
}
