import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import { coreCall } from '../core/core-client'
import {
  extractAgentLaunchOptions,
  type PtySpawnOptions,
  type PtySpawnResult
} from './pty-agent-launch'
import type { PtyStreamManager } from './pty-stream'
import { bindPanePtyId, clearBoundPaneByPtyId } from './pty-window-tab-registry'
import { toCoreAgentId } from './tauri-agent-catalog'

export const INFO_AGENT_RESUMED = '\r\n[Pandora] Core restarted, agent session resumed\r\n'
export const INFO_SHELL_RESTARTED = '\r\n[Pandora] Core restarted, new shell started\r\n'

export interface TrackedPaneLaunch {
  rendererId: string
  coreId: string
  paneKey?: string
  kind: 'agent' | 'shell'
  cwd?: string
  cols: number
  rows: number
  shellOverride?: string
  launchAgent?: TuiAgent
  model?: string
  effort?: string
}

export interface PtyRecoveryDeps {
  stream: PtyStreamManager
  resolveDefaultShell: () => string | undefined
}

export interface PtyRecoveryManager {
  trackPane: (entry: TrackedPaneLaunch) => void
  ensureTrackedFromSpawn: (id: string, opts: PtySpawnOptions, launchAgent?: TuiAgent) => void
  resolveCorePtyId: (id: string) => string
  resolveRendererPtyId: (coreId: string) => string
  updatePaneSize: (anyId: string, cols: number, rows: number) => void
  promoteRendererId: (sessionId: string, liveCoreId: string) => void
  untrackByAnyId: (anyId: string, clearRestart?: boolean) => void
  consumePendingRestart: (paneKey: string) => TrackedPaneLaunch | undefined
  recoverAllActivePanes: () => void
  resumeOrFailColdStartAgent: (
    opts: PtySpawnOptions,
    launchAgent: TuiAgent
  ) => Promise<PtySpawnResult>
}

export function buildRestartAgentLaunch(
  entry: TrackedPaneLaunch,
  worktreeId: string
): Pick<PtySpawnOptions, 'agentLaunch'> | Record<string, never> {
  if (!entry.launchAgent || (!entry.model && !entry.effort)) {
    return {}
  }
  return {
    agentLaunch: {
      launch: {
        agent: entry.launchAgent,
        target: { kind: 'existing', worktree: worktreeId },
        sessionOptions: {
          ...(entry.model ? { model: entry.model } : {}),
          ...(entry.effort ? { effort: entry.effort } : {})
        }
      }
    }
  }
}

export function createPtyRecoveryManager(deps: PtyRecoveryDeps): PtyRecoveryManager {
  const trackedByRendererId = new Map<string, TrackedPaneLaunch>()
  const coreToRendererId = new Map<string, string>()
  const anyToCoreId = new Map<string, string>()
  const pendingRestartByPaneKey = new Map<string, TrackedPaneLaunch>()
  let recovering = false
  let rerunRequested = false

  function resolveCorePtyId(id: string): string {
    return anyToCoreId.get(id) ?? id
  }

  function resolveRendererPtyId(coreId: string): string {
    return coreToRendererId.get(coreId) ?? coreId
  }

  function findEntryByAnyId(anyId: string): TrackedPaneLaunch | undefined {
    const rendererId = coreToRendererId.get(anyId) ?? anyId
    const direct = trackedByRendererId.get(rendererId)
    if (direct) return direct
    const mappedCore = anyToCoreId.get(anyId)
    if (!mappedCore) return undefined
    const mappedRenderer = coreToRendererId.get(mappedCore)
    return mappedRenderer ? trackedByRendererId.get(mappedRenderer) : undefined
  }

  function trackPane(entry: TrackedPaneLaunch): void {
    trackedByRendererId.set(entry.rendererId, entry)
    coreToRendererId.set(entry.coreId, entry.rendererId)
    anyToCoreId.set(entry.rendererId, entry.coreId)
    anyToCoreId.set(entry.coreId, entry.coreId)
    if (entry.paneKey) {
      pendingRestartByPaneKey.delete(entry.paneKey)
    }
  }

  function ensureTrackedFromSpawn(
    id: string,
    opts: PtySpawnOptions,
    launchAgent?: TuiAgent
  ): void {
    if (findEntryByAnyId(id)) return
    const paneKey = opts.tabId && opts.leafId ? `${opts.tabId}:${opts.leafId}` : undefined
    const extracted = extractAgentLaunchOptions(opts)
    trackPane({
      rendererId: id,
      coreId: id,
      ...(paneKey ? { paneKey } : {}),
      kind: launchAgent ? 'agent' : 'shell',
      ...(opts.cwd ? { cwd: opts.cwd } : {}),
      cols: opts.cols,
      rows: opts.rows,
      ...(opts.shellOverride ? { shellOverride: opts.shellOverride } : {}),
      ...(launchAgent ? { launchAgent } : {}),
      ...extracted
    })
  }

  function updatePaneSize(anyId: string, cols: number, rows: number): void {
    const entry = findEntryByAnyId(anyId)
    if (entry) {
      entry.cols = cols
      entry.rows = rows
    }
  }

  function untrackByAnyId(anyId: string, clearRestart = true): void {
    const entry = findEntryByAnyId(anyId)
    if (!entry) return
    trackedByRendererId.delete(entry.rendererId)
    coreToRendererId.delete(entry.coreId)
    for (const [alias, target] of anyToCoreId) {
      if (target === entry.coreId || alias === entry.rendererId || alias === entry.coreId) {
        anyToCoreId.delete(alias)
      }
    }
    if (clearRestart && entry.paneKey) {
      pendingRestartByPaneKey.delete(entry.paneKey)
    }
  }

  function promoteRendererId(sessionId: string, liveCoreId: string): void {
    const entry = findEntryByAnyId(liveCoreId)
    if (!entry || entry.rendererId === liveCoreId) return
    trackedByRendererId.delete(entry.rendererId)
    entry.rendererId = liveCoreId
    trackedByRendererId.set(liveCoreId, entry)
    coreToRendererId.set(liveCoreId, liveCoreId)
    anyToCoreId.set(sessionId, liveCoreId)
    anyToCoreId.set(liveCoreId, liveCoreId)
  }

  function consumePendingRestart(paneKey: string): TrackedPaneLaunch | undefined {
    const entry = pendingRestartByPaneKey.get(paneKey)
    if (entry) {
      pendingRestartByPaneKey.delete(paneKey)
    }
    return entry
  }

  function rebindPane(entry: TrackedPaneLaunch, newCoreId: string): void {
    const oldCoreId = entry.coreId
    coreToRendererId.delete(oldCoreId)
    entry.coreId = newCoreId
    coreToRendererId.set(newCoreId, entry.rendererId)
    for (const [alias, target] of anyToCoreId) {
      if (target === oldCoreId) {
        anyToCoreId.set(alias, newCoreId)
      }
    }
    anyToCoreId.set(entry.rendererId, newCoreId)
    anyToCoreId.set(newCoreId, newCoreId)
    if (entry.paneKey) {
      bindPanePtyId(entry.paneKey, newCoreId)
    }
    deps.stream.replaceActivePaneId(oldCoreId, newCoreId)
  }

  function failPaneWithCoreRestart(entry: TrackedPaneLaunch): void {
    const oldCoreId = entry.coreId
    const rendererId = entry.rendererId
    deps.stream.markPaneExited(oldCoreId)
    if (rendererId !== oldCoreId) {
      deps.stream.markPaneExited(rendererId)
    }
    untrackByAnyId(oldCoreId, false)
    if (entry.paneKey) {
      pendingRestartByPaneKey.set(entry.paneKey, { ...entry })
      clearBoundPaneByPtyId(oldCoreId)
      clearBoundPaneByPtyId(rendererId)
    }
    deps.stream.emitExit({ id: rendererId, code: 1, reason: 'core-restart' })
  }

  async function startAgentResume(entry: TrackedPaneLaunch): Promise<string> {
    const coreAgent = entry.launchAgent ? toCoreAgentId(entry.launchAgent) : null
    if (!coreAgent) {
      throw new Error(`Agent "${entry.launchAgent ?? 'unknown'}" tidak didukung`)
    }
    const started = await coreCall<{ pane_id: number }>('agent.start', {
      agent: coreAgent,
      ...(entry.cwd ? { cwd: entry.cwd } : {}),
      ...(entry.model ? { model: entry.model } : {}),
      ...(entry.effort ? { effort: entry.effort } : {}),
      resume: 'last',
      cols: entry.cols,
      rows: entry.rows
    })
    const newCoreId = String(started.pane_id)
    await coreCall<{ scrollback?: string }>('pane.attach', { id: started.pane_id })
    return newCoreId
  }

  async function respawnShell(entry: TrackedPaneLaunch): Promise<string> {
    const shell = entry.shellOverride?.trim() || deps.resolveDefaultShell()
    const spawned = await coreCall<{ id: number }>('pane.spawn', {
      ...(shell ? { command: shell } : {}),
      args: [],
      ...(entry.cwd ? { cwd: entry.cwd } : {}),
      cols: entry.cols,
      rows: entry.rows
    })
    const newCoreId = String(spawned.id)
    await coreCall<{ scrollback?: string }>('pane.attach', { id: spawned.id })
    return newCoreId
  }

  async function recoverTrackedPane(entry: TrackedPaneLaunch): Promise<void> {
    try {
      await coreCall('pane.attach', { id: Number(entry.coreId) })
      return
    } catch {
      if (trackedByRendererId.get(entry.rendererId) !== entry) {
        return
      }
    }

    if (entry.kind === 'agent') {
      try {
        const newCoreId = await startAgentResume(entry)
        rebindPane(entry, newCoreId)
        deps.stream.emitData(entry.rendererId, INFO_AGENT_RESUMED)
      } catch {
        failPaneWithCoreRestart(entry)
      }
      return
    }

    try {
      const newCoreId = await respawnShell(entry)
      rebindPane(entry, newCoreId)
      deps.stream.emitData(entry.rendererId, INFO_SHELL_RESTARTED)
    } catch {
      failPaneWithCoreRestart(entry)
    }
  }

  async function runRecoveryPass(): Promise<void> {
    const entries = [...trackedByRendererId.values()]
    const trackedCoreIds = new Set(entries.map((e) => e.coreId))
    const untrackedIds = deps.stream.getActivePaneIds().filter((id) => !trackedCoreIds.has(id))
    const untrackedTasks = untrackedIds.map((id) =>
      coreCall('pane.attach', { id: Number(id) }).catch(() => {
        deps.stream.untrackPane(id)
      })
    )
    await Promise.all([...entries.map((entry) => recoverTrackedPane(entry)), ...untrackedTasks])
  }

  function recoverAllActivePanes(): void {
    if (recovering) {
      rerunRequested = true
      return
    }
    recovering = true
    void runRecoveryPass().finally(() => {
      recovering = false
      if (rerunRequested) {
        rerunRequested = false
        recoverAllActivePanes()
      }
    })
  }

  async function resumeOrFailColdStartAgent(
    opts: PtySpawnOptions,
    launchAgent: TuiAgent
  ): Promise<PtySpawnResult> {
    const paneKey = opts.tabId && opts.leafId ? `${opts.tabId}:${opts.leafId}` : undefined
    const extracted = extractAgentLaunchOptions(opts)
    const draftEntry: TrackedPaneLaunch = {
      rendererId: opts.sessionId ?? paneKey ?? '0',
      coreId: opts.sessionId ?? paneKey ?? '0',
      ...(paneKey ? { paneKey } : {}),
      kind: 'agent',
      ...(opts.cwd ? { cwd: opts.cwd } : {}),
      cols: opts.cols,
      rows: opts.rows,
      launchAgent,
      ...extracted
    }
    try {
      const newId = await startAgentResume(draftEntry)
      if (paneKey) {
        bindPanePtyId(paneKey, newId)
      }
      trackPane({ ...draftEntry, rendererId: newId, coreId: newId })
      deps.stream.trackActivePane(newId)
      deps.stream.emitSpawned(newId)
      deps.stream.emitData(newId, INFO_AGENT_RESUMED)
      return { id: newId, launchAgent }
    } catch {
      if (paneKey) {
        pendingRestartByPaneKey.set(paneKey, draftEntry)
        clearBoundPaneByPtyId(draftEntry.coreId)
      }
      deps.stream.markPaneExited(draftEntry.rendererId)
      deps.stream.emitExit({ id: draftEntry.rendererId, code: 1, reason: 'core-restart' })
      return { id: draftEntry.rendererId, launchAgent }
    }
  }

  return {
    trackPane,
    ensureTrackedFromSpawn,
    resolveCorePtyId,
    resolveRendererPtyId,
    updatePaneSize,
    promoteRendererId,
    untrackByAnyId,
    consumePendingRestart,
    recoverAllActivePanes,
    resumeOrFailColdStartAgent
  }
}
