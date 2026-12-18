import type {
  AgentSessionAgentsResult,
  AgentSessionRegisteredAgent
} from '../../../../shared/agent-session/agent-discovery/agent-session-registered-agents'
import type { AgentSessionCapabilities } from '../../../../shared/agent-session/capabilities/agent-session-capabilities'
import type { StructuredAgentCreateSupportReply } from '../../../../shared/agent-session/lifecycle/operations/structured-agent-create-support-reply'
import type { RuntimeRpcResponse } from '../../../../shared/remote-runtime/rpc/runtime-rpc-envelope'
import { coreCall, isTauriRuntime } from '../core/core-client'
import { toCoreAgentId, toOrcaAgentId } from '../api/tauri-agent-catalog'
import {
  isRecord,
  okAgentSessionRpc,
  readNonEmptyString,
  supportsImagePrompts
} from './capabilities'
import type { CoreAgentListEntry } from './core-types'
import { resolveOrchByWorktree } from './session-registry'

type TuiAgent = Parameters<typeof toCoreAgentId>[0]

const MINIMAL_AGENT_CAPABILITIES: AgentSessionCapabilities = {
  rewind: false,
  compact: false,
  threadGoal: false,
  contextUsage: false,
  imagePrompts: false,
  steering: 'queue',
  approvalEnforcement: 'provider'
}

export function isCoreAgentChatEligible(entry: CoreAgentListEntry): boolean {
  if (!entry.installed || !entry.chat) return false
  return entry.chat.ack_required ? entry.chat.ack === true : true
}

async function listCoreAgents(): Promise<CoreAgentListEntry[]> {
  if (!isTauriRuntime()) return []
  const items = await coreCall<CoreAgentListEntry[]>('agent.list', {})
  return Array.isArray(items) ? items : []
}

export async function findEligibleCoreAgent(
  orcaAgentId: string
): Promise<CoreAgentListEntry | null> {
  const coreId = toCoreAgentId(orcaAgentId as TuiAgent)
  if (!coreId) return null
  const agents = await listCoreAgents()
  const entry = agents.find((item) => item.id === coreId)
  return entry && isCoreAgentChatEligible(entry) ? entry : null
}

export async function handleAgentSessionAgents(): Promise<
  RuntimeRpcResponse<AgentSessionAgentsResult>
> {
  try {
    const entries = await listCoreAgents()
    const agents: AgentSessionRegisteredAgent[] = []
    for (const entry of entries) {
      if (!isCoreAgentChatEligible(entry)) continue
      const orcaId = toOrcaAgentId(entry.id)
      if (!orcaId) continue
      agents.push({
        agent: orcaId,
        capabilities: supportsImagePrompts(orcaId)
          ? { ...MINIMAL_AGENT_CAPABILITIES, imagePrompts: true }
          : MINIMAL_AGENT_CAPABILITIES
      })
    }
    return okAgentSessionRpc('tauri-agent-session-agents', { agents })
  } catch {
    return okAgentSessionRpc('tauri-agent-session-agents', { agents: [] })
  }
}

export async function handleAgentSessionCreateSupport(
  params: unknown
): Promise<RuntimeRpcResponse<StructuredAgentCreateSupportReply>> {
  const record = isRecord(params) ? params : {}
  const agent = readNonEmptyString(record, 'agent')
  const worktree = readNonEmptyString(record, 'worktree')
  if (!agent) {
    return okAgentSessionRpc('tauri-agent-session-create-support', {
      supported: false,
      reason: 'agent'
    })
  }
  try {
    const eligible = await findEligibleCoreAgent(agent)
    if (!eligible) {
      return okAgentSessionRpc('tauri-agent-session-create-support', {
        supported: false,
        reason: 'agent'
      })
    }
    const orch = worktree ? await resolveOrchByWorktree(worktree) : null
    if (!orch) {
      return okAgentSessionRpc('tauri-agent-session-create-support', {
        supported: false,
        reason: 'workspace-access'
      })
    }
    return okAgentSessionRpc('tauri-agent-session-create-support', { supported: true })
  } catch {
    return okAgentSessionRpc('tauri-agent-session-create-support', {
      supported: false,
      reason: 'agent'
    })
  }
}
