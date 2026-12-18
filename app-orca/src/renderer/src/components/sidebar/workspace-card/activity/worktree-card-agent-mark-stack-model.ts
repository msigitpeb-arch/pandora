import { agentRowDisplayDotState } from '../../../../../../shared/agent-row-dot-state'
import type { AgentDotState } from '@/components/agent/status/AgentStateDot'
import type { DashboardAgentRow } from '@/components/dashboard/rows/dashboard-agent-row'
import { resolveRowProgramStatus } from '@/lib/program-status/agent-row-presentation'
import { isTauriRuntime } from '@/tauri/core/core-client'
import { getOrchestrationSettingsSnapshot } from '@/tauri/orchestration/orchestration-settings'
import type { SlotAgentLine } from '../slots/worktree-card-slot-agent-signals'
import type { SlotLineSignal } from '../slots/worktree-card-slot-signal'
import { SUMMARY_STATE_ORDER } from './worktree-card-agent-summary'

export type MarkBadgeKind = 'needs' | 'failed' | 'working' | 'monitoring' | null

export type AgentMarkEntry = {
  paneKey: string
  kind: DashboardAgentRow['agentType']
  badge: MarkBadgeKind
  dimmed?: boolean
}

export type AgentMarkStackSummary = {
  marks: readonly AgentMarkEntry[]
  totalCount: number
  overflowBadge: MarkBadgeKind
  rootDotStates: readonly AgentDotState[]
}

const MAX_DISPLAYED_AGENTS = 4
const EMPTY_MARK_STACK_SUMMARY: AgentMarkStackSummary = {
  marks: [],
  totalCount: 0,
  overflowBadge: null,
  rootDotStates: []
}

const MARK_BADGE_PRIORITY: Record<Exclude<MarkBadgeKind, null>, number> = {
  needs: 0,
  failed: 1,
  working: 2,
  monitoring: 3
}

const BADGE_MIN_DOT_STATE: Record<Exclude<MarkBadgeKind, null>, AgentDotState> = {
  needs: 'permission',
  failed: 'failed',
  working: 'working',
  monitoring: 'monitoring'
}

const DOT_STATE_RANK = new Map(SUMMARY_STATE_ORDER.map((state, index) => [state, index]))

function moreUrgentBadge(a: MarkBadgeKind, b: MarkBadgeKind): MarkBadgeKind {
  if (!a) return b
  if (!b) return a
  return MARK_BADGE_PRIORITY[a] <= MARK_BADGE_PRIORITY[b] ? a : b
}

function signalToMarkBadge(signal: SlotLineSignal | undefined): MarkBadgeKind {
  if (!signal) return null
  if (signal.kind === 'needs') return 'needs'
  if (signal.kind === 'failed') return 'failed'
  if (signal.kind === 'working') return signal.monitoring ? 'monitoring' : 'working'
  return null
}

function rowFallbackBadge(row: DashboardAgentRow): MarkBadgeKind {
  const { presentation, dotStateOverride } = resolveRowProgramStatus(row)
  const dotState = dotStateOverride ?? agentRowDisplayDotState(row)
  if (
    presentation.attention ||
    dotState === 'waiting' ||
    dotState === 'blocked' ||
    dotState === 'permission'
  ) {
    return 'needs'
  }
  if (dotState === 'failed') return 'failed'
  if (dotState === 'working') return 'working'
  if (dotState === 'monitoring') return 'monitoring'
  return null
}

function lookupRowBadge(
  row: DashboardAgentRow,
  index: number | null,
  signalLines: readonly SlotAgentLine[] | undefined,
  getSignalByPaneKey: () => Map<string, SlotLineSignal>
): MarkBadgeKind {
  if (!signalLines?.length) {
    return rowFallbackBadge(row)
  }
  if (index !== null) {
    const aligned = signalLines[index]
    if (aligned && aligned.agent === row) {
      return signalToMarkBadge(aligned.signal)
    }
  }
  return signalToMarkBadge(getSignalByPaneKey().get(row.paneKey))
}

function resolveSubtreeBadge(
  root: DashboardAgentRow,
  index: number,
  signalLines: readonly SlotAgentLine[] | undefined,
  getSignalByPaneKey: () => Map<string, SlotLineSignal>,
  childrenByParentPaneKey: ReadonlyMap<string, readonly DashboardAgentRow[]> | undefined
): MarkBadgeKind {
  let badge = lookupRowBadge(root, index, signalLines, getSignalByPaneKey)
  const directChildren = childrenByParentPaneKey?.get(root.paneKey)
  if (!directChildren?.length) {
    return badge
  }
  const visited = new Set<string>([root.paneKey])
  const stack: DashboardAgentRow[] = [...directChildren]
  while (stack.length > 0) {
    const node = stack.pop()!
    if (visited.has(node.paneKey)) continue
    visited.add(node.paneKey)
    badge = moreUrgentBadge(badge, lookupRowBadge(node, null, signalLines, getSignalByPaneKey))
    if (badge === 'needs') return badge
    for (const child of childrenByParentPaneKey?.get(node.paneKey) ?? []) {
      stack.push(child)
    }
  }
  return badge
}

function rowEffectiveDotState(row: DashboardAgentRow): AgentDotState {
  const { presentation, dotStateOverride } = resolveRowProgramStatus(row)
  const dotState = dotStateOverride ?? agentRowDisplayDotState(row)
  return presentation.attention ? promoteDotStateForBadge(dotState, 'needs') : dotState
}

function promoteDotStateForBadge(dotState: AgentDotState, badge: MarkBadgeKind): AgentDotState {
  if (!badge) return dotState
  const badgeState = BADGE_MIN_DOT_STATE[badge]
  return (DOT_STATE_RANK.get(dotState) ?? Infinity) <= (DOT_STATE_RANK.get(badgeState) ?? Infinity)
    ? dotState
    : badgeState
}

export function hasMultipleDotStates(dotStates: readonly AgentDotState[]): boolean {
  if (dotStates.length <= 1) return false
  const first = dotStates[0]
  for (let index = 1; index < dotStates.length; index += 1) {
    if (dotStates[index] !== first) return true
  }
  return false
}

function collectDisplayItems(
  rootRows: readonly DashboardAgentRow[],
  childrenByParentPaneKey?: ReadonlyMap<string, readonly DashboardAgentRow[]>
): Array<{ row: DashboardAgentRow; index: number | null; dimmed: boolean }> {
  const orchestrate = isTauriRuntime() && getOrchestrationSettingsSnapshot().enabled
  const items: Array<{ row: DashboardAgentRow; index: number | null; dimmed: boolean }> = []
  for (let index = 0; index < rootRows.length; index++) {
    const row = rootRows[index]
    items.push({ row, index, dimmed: false })
    if (orchestrate && row.tab.isOrchestrator === true) {
      for (const child of childrenByParentPaneKey?.get(row.paneKey) ?? []) {
        items.push({ row: child, index: null, dimmed: true })
      }
    }
  }
  return items
}

/** Single-pass top-4 agent summary in stable row order; rolls up subagent and overflow badges. */
export function buildAgentMarkStackSummary(
  rootRows: readonly DashboardAgentRow[],
  signalLines: readonly SlotAgentLine[] | undefined,
  childrenByParentPaneKey?: ReadonlyMap<string, readonly DashboardAgentRow[]>
): AgentMarkStackSummary {
  if (rootRows.length === 0) {
    return EMPTY_MARK_STACK_SUMMARY
  }

  let signalByPaneKey: Map<string, SlotLineSignal> | null = null
  const getSignalByPaneKey = (): Map<string, SlotLineSignal> => {
    if (!signalByPaneKey) {
      signalByPaneKey = new Map<string, SlotLineSignal>()
      if (signalLines) {
        for (const line of signalLines) {
          signalByPaneKey.set(line.agent.paneKey, line.signal)
        }
      }
    }
    return signalByPaneKey
  }

  const displayItems = collectDisplayItems(rootRows, childrenByParentPaneKey)
  const totalCount = displayItems.length
  const displayCount = Math.min(totalCount, MAX_DISPLAYED_AGENTS)
  const marks: AgentMarkEntry[] = []
  const rootDotStates: AgentDotState[] = []
  let overflowBadge: MarkBadgeKind = null

  for (let i = 0; i < totalCount; i++) {
    const { row, index, dimmed } = displayItems[i]
    const badge =
      index !== null && !dimmed
        ? resolveSubtreeBadge(row, index, signalLines, getSignalByPaneKey, childrenByParentPaneKey)
        : lookupRowBadge(row, null, signalLines, getSignalByPaneKey)
    if (i < displayCount) {
      marks.push({ paneKey: row.paneKey, kind: row.agentType, badge, ...(dimmed ? { dimmed } : {}) })
    } else {
      overflowBadge = moreUrgentBadge(overflowBadge, badge)
    }
    if (!dimmed) {
      rootDotStates.push(promoteDotStateForBadge(rowEffectiveDotState(row), badge))
    }
  }

  return { marks, totalCount, overflowBadge, rootDotStates }
}
