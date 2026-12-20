import { shallow } from '@/store/shallow'
import { orchestrationContextsEqual } from '@/store/slices/agent-status/orchestration/agent-status-orchestration-context'
import { structuredAgentSessionOwnerInputs } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import type { DashboardAgentRow } from '@/components/dashboard/rows/dashboard-agent-row'
import { applyAgentRowLineage } from '@/components/dashboard/rows/agent-row-lineage'
import type { AppState } from '@/store/types'
import type { AgentStatusEntry } from '../../../../../../shared/agent-status/contracts/agent-status-types'
import type { ExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import { reuseArrayIfEqual } from './worktree-agent-row-selectors'
import { createWorktreeAgentHostOwnership } from './worktree-agent-host-ownership'
import {
  isWorktreeOrchestrator,
  projectOrchestratorAgentRows
} from './worktree-agent-row-orchestration'
import { isTauriRuntime } from '@/tauri/core/core-client'
import { getOrchestrationSettingsSnapshot } from '@/tauri/orchestration/orchestration-settings'

export const EMPTY_AGENT_ROWS: DashboardAgentRow[] = []

function entriesEqual(a: AgentStatusEntry, b: AgentStatusEntry): boolean {
  if (a === b) {
    return true
  }
  const orchestrationEqual =
    a.orchestration === b.orchestration ||
    (a.orchestration !== undefined &&
      b.orchestration !== undefined &&
      orchestrationContextsEqual(a.orchestration, b.orchestration))
  return orchestrationEqual && shallow({ ...a, orchestration: b.orchestration }, b)
}

function reuseUnchangedRows(previous: DashboardAgentRow[], next: DashboardAgentRow[]) {
  const byPaneKey = new Map(previous.map((row) => [row.paneKey, row]))
  return reuseArrayIfEqual(
    previous,
    next.map((row) => {
      const old = byPaneKey.get(row.paneKey)
      return old &&
        shallow(old.tab, row.tab) &&
        shallow(old.lineage, row.lineage) &&
        entriesEqual(old.entry, row.entry) &&
        shallow({ ...old, tab: row.tab, lineage: row.lineage, entry: row.entry }, row)
        ? old
        : row
    })
  )
}

/** The row model shared by mounted cards and hidden-workspace summaries. */
export function createWorktreeAgentRowsSelector(worktreeId: string, hostId?: ExecutionHostId) {
  const ownership = hostId ? createWorktreeAgentHostOwnership(worktreeId, hostId) : null
  let previous: DashboardAgentRow[] | undefined
  let prevOrchestrate: boolean | undefined
  let result = EMPTY_AGENT_ROWS
  return (state: AppState): DashboardAgentRow[] => {
    // The keyed projection owns the workspace's rows; a host only filters them.
    const rows = state.agentStatusByPaneKey.projection.list(worktreeId)
    const orchestrate =
      isTauriRuntime() &&
      getOrchestrationSettingsSnapshot().enabled &&
      isWorktreeOrchestrator(state, worktreeId)
    if (!ownership || rows.length === 0) {
      if (rows === previous && prevOrchestrate === orchestrate) {
        return result
      }
      const projected = orchestrate
        ? reuseUnchangedRows(
            result,
            applyAgentRowLineage(
              projectOrchestratorAgentRows(rows, { enabled: true, isOrchestratorWorkspace: true })
            )
          )
        : rows
      previous = rows
      prevOrchestrate = orchestrate
      result = projected
      return projected
    }
    if (rows === previous && prevOrchestrate === orchestrate && !ownership.stale(state)) {
      return result
    }
    previous = rows
    prevOrchestrate = orchestrate
    const owned = rows.filter(ownership.record(state, rows))
    const base = orchestrate
      ? projectOrchestratorAgentRows(owned, { enabled: true, isOrchestratorWorkspace: true })
      : owned
    // Same-ID twins on another host are rare; an unfiltered list keeps the projection's rows.
    result =
      !orchestrate && owned.length === rows.length
        ? rows
        : // Re-lineage clones every row, so keep unchanged ones for card memos.
          reuseUnchangedRows(result, applyAgentRowLineage(base))
    return result
  }
}

/** Root keys a host-scoped card renders; returns `keys` itself while every row is on the host. */
export function createWorktreeAgentHostKeysSelector(worktreeId: string, hostId: ExecutionHostId) {
  const ownership = createWorktreeAgentHostOwnership(worktreeId, hostId)
  let prevKeys: readonly string[] | undefined
  let prevProjection: AppState['agentStatusByPaneKey']['projection'] | undefined
  let prevRevision = -1
  let result: readonly string[] = []
  return (state: AppState, keys: readonly string[]): readonly string[] => {
    const projection = state.agentStatusByPaneKey.projection
    const revision = projection.revision(worktreeId)
    if (keys.length === 0) {
      prevKeys = keys
      prevProjection = projection
      prevRevision = revision
      result = keys
      return keys
    }
    // Any row change in this workspace moves its revision, so unchanged roots are not read.
    if (
      prevKeys === keys &&
      prevProjection === projection &&
      prevRevision === revision &&
      !ownership.stale(state)
    ) {
      return result
    }
    prevKeys = keys
    prevProjection = projection
    prevRevision = revision
    const rows = keys.map((key) => projection.row(key))
    const belongs = ownership.record(state, rows)
    const owned = keys.filter((_, index) => {
      const row = rows[index]
      return !row || belongs(row)
    })
    result = owned.length === keys.length ? keys : owned
    return result
  }
}

const sharedSelectors = new Map<string, ReturnType<typeof createWorktreeAgentRowsSelector>>()
const SHARED_SELECTOR_LIMIT = 2048

/**
 * One live-store row selector per workspace and host, shared by the card's own rows and the
 * lineage rollup so a status change projects the rows once. Least recently used is evicted, so
 * workspaces still being read keep their memo above the cap.
 */
export function getSharedWorktreeAgentRowsSelector(worktreeId: string, hostId?: ExecutionHostId) {
  const key = `${hostId ?? ''}\n${worktreeId}`
  let selector = sharedSelectors.get(key)
  if (selector) {
    sharedSelectors.delete(key)
  } else {
    selector = createWorktreeAgentRowsSelector(worktreeId, hostId)
    if (sharedSelectors.size >= SHARED_SELECTOR_LIMIT) {
      sharedSelectors.delete(sharedSelectors.keys().next().value!)
    }
  }
  sharedSelectors.set(key, selector)
  return selector
}

/** Structural ownership, live status, and acknowledgements used by lineage summaries. */
export function worktreeAgentProjectionInputs(state: AppState): readonly unknown[] {
  return [
    state.tabsByWorktree,
    state.unifiedTabsByWorktree,
    state.migrationUnsupportedByPtyId,
    state.ptyIdsByTabId,
    state.terminalLayoutsByTabId,
    state.runtimeAgentOrchestrationByPaneKey,
    state.remoteAgentOrchestrationByHost,
    state.paneForegroundAgentByPaneKey,
    ...structuredAgentSessionOwnerInputs(state),
    state.runtimePaneTitlesByTabId,
    state.agentStatusByPaneKey,
    state.agentStatusEpoch,
    state.acknowledgedAgentsByPaneKey
  ]
}
