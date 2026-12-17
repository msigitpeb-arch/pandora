export type CoreSessionState = 'idle' | 'starting' | 'working' | 'blocked' | 'exited'

export type CoreAgentChatInfo = {
  protocol: string
  models: Array<{ id: string; name: string; unavailable?: string }>
  effort_values: Array<{ id: string; name: string }>
  ack_required: boolean
  ack: boolean
}

export type CoreAgentListEntry = {
  id: string
  name: string
  installed: boolean
  chat: CoreAgentChatInfo | null
}

export type CoreSessionPermissionOption = {
  id: string
  name: string
  kind: string
}

export type CoreSessionPlanEntry = {
  content: string
  status: string
}

export type CoreSessionAttachment = {
  path: string
  mime?: string
}

export type CoreSessionItem =
  | {
      item_id: string
      seq: number
      kind: 'user'
      text: string
      client_message_id?: string
      attachments?: CoreSessionAttachment[]
    }
  | { item_id: string; seq: number; kind: 'agent'; text: string }
  | { item_id: string; seq: number; kind: 'thought'; text: string }
  | {
      item_id: string
      seq: number
      kind: 'tool'
      tool_id: string
      title: string
      tool_kind: string
      status: 'pending' | 'in_progress' | 'completed' | 'failed'
      detail?: string | null
    }
  | {
      item_id: string
      seq: number
      kind: 'permission'
      request_id: string
      title: string
      options: CoreSessionPermissionOption[]
      status: 'pending' | 'allowed' | 'denied' | 'cancelled'
      chosen?: string | null
    }
  | { item_id: string; seq: number; kind: 'plan'; entries: CoreSessionPlanEntry[] }
  | { item_id: string; seq: number; kind: 'turn_end'; stop_reason: string; duration_ms: number }
  | { item_id: string; seq: number; kind: 'error'; message: string }
  | { item_id: string; seq: number; kind: 'exited'; code?: number | null }
  | {
      item_id: string
      seq: number
      kind: 'agent_switch'
      from: string
      to: string
      from_model?: string | null
      to_model?: string | null
    }
  | { item_id: string; seq: number; kind: 'status'; text: string }

export type CoreSessionHistory = {
  items: CoreSessionItem[]
  state: CoreSessionState
  models: Array<{ id: string; name: string; unavailable?: string }>
  current_model: string | null
  effort_values: Array<{ id: string; name: string }>
  current_effort: string | null
}

export function isWorkingSessionState(state: CoreSessionState): boolean {
  return state === 'starting' || state === 'working' || state === 'blocked'
}

export function parseItemSeq(itemId: string): number {
  const match = /^item-(\d+)$/.exec(itemId)
  return match ? Number(match[1]) : 0
}

export function epochForOrch(orchId: number): string {
  return `core-${orchId}`
}
