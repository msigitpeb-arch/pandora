import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import { isTuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent-config'

export type CoreAgentId = 'agy' | 'claude' | 'codex' | 'gemini' | 'opencode'

const CORE_TO_ORCA_AGENT: Record<CoreAgentId, TuiAgent> = {
  agy: 'antigravity',
  claude: 'claude',
  codex: 'codex',
  gemini: 'gemini',
  opencode: 'opencode'
}

const ORCA_TO_CORE_AGENT: Partial<Record<TuiAgent, CoreAgentId>> = {
  antigravity: 'agy',
  claude: 'claude',
  codex: 'codex',
  gemini: 'gemini',
  opencode: 'opencode'
}

export function toOrcaAgentId(coreId: string): TuiAgent | null {
  if (Object.hasOwn(CORE_TO_ORCA_AGENT, coreId)) {
    return CORE_TO_ORCA_AGENT[coreId as CoreAgentId]
  }
  return isTuiAgent(coreId) ? coreId : null
}

export function toCoreAgentId(orcaAgent: TuiAgent): CoreAgentId | null {
  return Object.hasOwn(ORCA_TO_CORE_AGENT, orcaAgent)
    ? (ORCA_TO_CORE_AGENT[orcaAgent] ?? null)
    : null
}
