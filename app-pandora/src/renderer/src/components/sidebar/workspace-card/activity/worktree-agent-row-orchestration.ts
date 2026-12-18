import type {
  AgentStatusEntry,
  AgentStatusOrchestrationContext
} from '../../../../../../shared/agent-status/contracts/agent-status-types'
import type { DashboardAgentRow } from '@/components/dashboard/rows/dashboard-agent-row'
import { orchestrationContextsEqual } from '@/store/slices/agent-status/orchestration/agent-status-orchestration-context'
import type { AppState } from '@/store/types'

export function isWorktreeOrchestrator(
  state: Pick<AppState, 'worktreesByRepo'>,
  worktreeId: string
): boolean {
  for (const list of Object.values(state.worktreesByRepo ?? {})) {
    for (const worktree of list) {
      if (worktree.id === worktreeId) {
        return worktree.isOrchestrator === true
      }
    }
  }
  return false
}

export function projectOrchestratorAgentRows(
  rows: DashboardAgentRow[],
  options: { enabled: boolean; isOrchestratorWorkspace: boolean }
): DashboardAgentRow[] {
  if (!options.enabled || !options.isOrchestratorWorkspace || rows.length === 0) {
    return rows
  }
  const orchestratorRow =
    rows.find((row) => row.tab.isOrchestrator === true) ??
    rows.find((row) => !row.entry.orchestration?.parentPaneKey)
  if (!orchestratorRow) {
    return rows
  }
  const projected: DashboardAgentRow[] = [orchestratorRow]
  for (const row of rows) {
    if (row === orchestratorRow) {
      continue
    }
    if (row.entry.orchestration?.parentPaneKey) {
      projected.push(row)
      continue
    }
    projected.push({
      ...row,
      entry: {
        ...row.entry,
        orchestration: {
          ...row.entry.orchestration,
          taskId: row.entry.orchestration?.taskId ?? `orch:${orchestratorRow.paneKey}`,
          dispatchId: row.entry.orchestration?.dispatchId ?? row.paneKey,
          parentPaneKey: orchestratorRow.paneKey
        }
      }
    })
  }
  return projected
}

export function entryWithRuntimeOrchestration(
  entry: AgentStatusEntry,
  runtimeAgentOrchestrationByPaneKey: Record<string, AgentStatusOrchestrationContext> | undefined
): AgentStatusEntry {
  const runtimeOrchestration = runtimeAgentOrchestrationByPaneKey?.[entry.paneKey]
  const sameDispatch =
    entry.orchestration &&
    runtimeOrchestration &&
    entry.orchestration.taskId === runtimeOrchestration.taskId &&
    entry.orchestration.dispatchId === runtimeOrchestration.dispatchId
  if (entry.orchestration && runtimeOrchestration && !sameDispatch) {
    return entry
  }
  const orchestration =
    sameDispatch && entry.orchestration && runtimeOrchestration
      ? { ...entry.orchestration, ...runtimeOrchestration }
      : (runtimeOrchestration ?? entry.orchestration)
  if (!orchestration || orchestration === entry.orchestration) {
    return entry
  }
  if (entry.orchestration && orchestrationContextsEqual(entry.orchestration, orchestration)) {
    return entry
  }
  // Reuse metadata only within the same dispatch so recycled terminals cannot inherit stale parents.
  return { ...entry, orchestration }
}
