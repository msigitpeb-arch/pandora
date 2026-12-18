import { agentSessionFailureWords } from '../../../../shared/agent-session/failures/agent-session-failure-words'
import { isStructuredAgentId } from '../../../../shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle-encoding'
import { AGENT_SESSION_HARNESS_SWITCHED_PRESENTATION } from '../../../../shared/agent-session/lifecycle/provider-switch/agent-session-provider-switch'
import {
  isAgentJournalPromptIntent,
  type AgentJournalApprovalItem,
  type AgentJournalItemBody,
  type AgentJournalPromptIntent,
  type AgentJournalRenderItem,
  type AgentJournalResolution,
  type AgentJournalStatusItem,
  type AgentJournalToolCallItem
} from '../../../../shared/agent-session/journal/agent-session-journal-types'
import { agentJournalSubmissionKey } from '../../../../shared/agent-session/journal/agent-session-journal-item-key'
import { toOrcaAgentId } from '../api/tauri-agent-catalog'
import type { CoreSessionItem, CoreSessionPlanEntry } from './core-types'

function mapToolState(
  status: Extract<CoreSessionItem, { kind: 'tool' }>['status']
): AgentJournalToolCallItem['state'] {
  if (status === 'pending' || status === 'in_progress') return 'running'
  return status
}

function mapToolItem(item: Extract<CoreSessionItem, { kind: 'tool' }>): AgentJournalToolCallItem {
  const detail = typeof item.detail === 'string' && item.detail.length > 0 ? item.detail : undefined
  return {
    kind: 'tool-call',
    name: item.title || item.tool_kind || 'tool',
    input: item.tool_kind ? { kind: item.tool_kind } : {},
    callId: item.tool_id,
    state: mapToolState(item.status),
    ...(detail
      ? {
          output: {
            head: detail,
            byteLength: new TextEncoder().encode(detail).byteLength,
            digest: '',
            truncated: false
          }
        }
      : {})
  }
}

function mapPermissionIntent(kind: string): AgentJournalPromptIntent | undefined {
  const normalized = kind.replace(/-/g, '_')
  return isAgentJournalPromptIntent(normalized) ? normalized : undefined
}

function mapPermissionResolution(
  status: Extract<CoreSessionItem, { kind: 'permission' }>['status'],
  chosen: string | null | undefined,
  observedAt: number
): AgentJournalResolution {
  if (status === 'pending') {
    return { state: 'pending', selectedOptionId: null, resolvedBy: null, resolvedAt: null }
  }
  if (status === 'cancelled') {
    return {
      state: 'cancelled',
      selectedOptionId: null,
      resolvedBy: null,
      resolvedAt: observedAt,
      cancelCause: 'aborted'
    }
  }
  return {
    state: 'resolved',
    selectedOptionId: chosen ?? null,
    resolvedBy: 'local',
    resolvedAt: observedAt
  }
}

function mapPermissionItem(
  item: Extract<CoreSessionItem, { kind: 'permission' }>,
  observedAt: number
): AgentJournalApprovalItem {
  return {
    kind: 'approval',
    title: item.title,
    detail: null,
    options: item.options.map((option) => {
      const intent = mapPermissionIntent(option.kind)
      return {
        id: option.id,
        label: option.name || option.id,
        ...(intent ? { intent } : {})
      }
    }),
    resolution: mapPermissionResolution(item.status, item.chosen, observedAt)
  }
}

function formatPlanText(entries: readonly CoreSessionPlanEntry[]): string {
  if (entries.length === 0) return 'Plan cleared.'
  return entries.map((entry) => `[${entry.status}] ${entry.content}`).join('\n')
}

function mapAgentSwitchItem(
  item: Extract<CoreSessionItem, { kind: 'agent_switch' }>
): AgentJournalStatusItem {
  const fromAgent = toOrcaAgentId(item.from)
  const toAgent = toOrcaAgentId(item.to)
  if (fromAgent && toAgent && isStructuredAgentId(fromAgent) && isStructuredAgentId(toAgent)) {
    return {
      kind: 'status',
      presentation: AGENT_SESSION_HARNESS_SWITCHED_PRESENTATION,
      text: `Switched from ${fromAgent} to ${toAgent}`,
      harnessSwitch: {
        fromAgent,
        toAgent,
        ...(typeof item.to_model === 'string' && item.to_model.length > 0
          ? { toModel: item.to_model }
          : {})
      }
    }
  }
  return { kind: 'status', text: `Switched agent from ${item.from} to ${item.to}.` }
}

function mapErrorItem(message: string): AgentJournalStatusItem {
  const words = agentSessionFailureWords(
    { kind: 'providerResponseFailed', detail: { text: message, audience: 'person' } },
    { surface: 'row' }
  )
  return { kind: 'status', tone: 'error', ...words }
}

function mapItemBody(item: CoreSessionItem, observedAt: number): AgentJournalItemBody {
  switch (item.kind) {
    case 'user':
      return {
        kind: 'message',
        role: 'user',
        blocks: [
          ...(item.text ? [{ type: 'text' as const, text: item.text }] : []),
          ...(item.attachments ?? []).map((att) => ({
            type: 'image-ref' as const,
            path: att.path
          }))
        ]
      }
    case 'agent':
      return { kind: 'message', role: 'assistant', blocks: [{ type: 'text', text: item.text }] }
    case 'thought':
      return { kind: 'message', role: 'reasoning', blocks: [{ type: 'text', text: item.text }] }
    case 'tool':
      return mapToolItem(item)
    case 'permission':
      return mapPermissionItem(item, observedAt)
    case 'turn_end':
      return {
        kind: 'turn',
        turnId: item.item_id,
        state: 'completed',
        durationMs: item.duration_ms,
        completedAt: observedAt
      }
    case 'error':
      return mapErrorItem(item.message)
    case 'exited':
      return {
        kind: 'status',
        text:
          typeof item.code === 'number'
            ? `Agent exited (code ${item.code}).`
            : 'Agent exited.'
      }
    case 'agent_switch':
      return mapAgentSwitchItem(item)
    case 'status':
      return { kind: 'status', text: item.text }
    case 'plan':
      return { kind: 'status', text: formatPlanText(item.entries) }
  }
}

export function mapSessionItem(
  item: CoreSessionItem,
  revision: number,
  observedAt: number = Date.now()
): AgentJournalRenderItem {
  const itemId =
    item.kind === 'user' &&
    typeof item.client_message_id === 'string' &&
    item.client_message_id.length > 0
      ? agentJournalSubmissionKey(item.client_message_id)
      : item.item_id
  return {
    itemId,
    revision,
    sequence: item.seq,
    observedAt,
    body: mapItemBody(item, observedAt)
  }
}
