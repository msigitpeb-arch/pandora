import type { PaneAttachReply, PaneAttachRequest } from '../../../../shared/terminal/pty/lifecycle/pane-attach-reply'
import type { PtySpawnOptions, PtySpawnResult } from './pty-agent-launch'
import { buildRestartAgentLaunch, type TrackedPaneLaunch } from './pty-recovery'
import { parseWorktreeId } from './worktree-orch-id'
import {
  bindPanePtyId,
  clearPaneWindowTabState,
  consumePendingWindowTabStart,
  getBoundPanePtyId
} from './pty-window-tab-registry'

export interface PaneAttacherDeps {
  consumePendingRestart: (paneKey: string) => TrackedPaneLaunch | undefined
  tryReattach: (boundPtyId: string) => Promise<PtySpawnResult | null>
  getSpawnImpl: () => (opts: PtySpawnOptions) => Promise<PtySpawnResult>
}

function extractWorktreePath(worktreeId: string): string | undefined {
  if (!worktreeId.includes('::')) return undefined
  const { path } = parseWorktreeId(worktreeId)
  return path.length > 0 ? path : undefined
}

function buildAttachSpawnOpts(
  request: PaneAttachRequest,
  paneKey: string,
  consumePendingRestart: PaneAttacherDeps['consumePendingRestart']
): PtySpawnOptions {
  const pending = consumePendingWindowTabStart(paneKey)
  const restartFallback = !pending ? consumePendingRestart(paneKey) : undefined
  const cwd = pending?.cwd ?? restartFallback?.cwd ?? extractWorktreePath(request.worktreeId)
  const shellOverride = pending?.shell ?? restartFallback?.shellOverride
  const launchAgent = pending?.launchAgent ?? restartFallback?.launchAgent
  return {
    cols: request.cols,
    rows: request.rows,
    worktreeId: request.worktreeId,
    tabId: request.tabId,
    leafId: request.leafId,
    ...(cwd ? { cwd } : {}),
    ...(shellOverride ? { shellOverride } : {}),
    ...(pending?.command ? { command: pending.command } : {}),
    ...(pending?.env ? { env: pending.env } : {}),
    ...(pending?.envToDelete ? { envToDelete: pending.envToDelete } : {}),
    ...(launchAgent ? { launchAgent } : {}),
    ...(pending?.agentLaunch ? { agentLaunch: pending.agentLaunch } : {}),
    ...(pending?.startupCommandDelivery
      ? { startupCommandDelivery: pending.startupCommandDelivery }
      : {}),
    ...(restartFallback ? buildRestartAgentLaunch(restartFallback, request.worktreeId) : {})
  }
}

async function spawnAndBindPane(
  request: PaneAttachRequest,
  paneKey: string,
  deps: PaneAttacherDeps
): Promise<PaneAttachReply<PtySpawnResult>> {
  const spawnOpts = buildAttachSpawnOpts(request, paneKey, deps.consumePendingRestart)
  const spawnImpl =
    typeof window !== 'undefined' && window.api?.pty?.spawn
      ? window.api.pty.spawn
      : deps.getSpawnImpl()
  const terminal = await spawnImpl(spawnOpts)
  bindPanePtyId(paneKey, terminal.id)
  return { state: 'attached', terminal }
}

export function createTauriPaneAttacher(
  deps: PaneAttacherDeps
): (request: PaneAttachRequest) => Promise<PaneAttachReply<PtySpawnResult>> {
  const inFlightAttachByPaneKey = new Map<string, Promise<PaneAttachReply<PtySpawnResult>>>()

  return async function attachPane(
    request: PaneAttachRequest
  ): Promise<PaneAttachReply<PtySpawnResult>> {
    const paneKey = `${request.tabId}:${request.leafId}`
    const boundPtyId = getBoundPanePtyId(paneKey)
    if (boundPtyId) {
      const reattached = await deps.tryReattach(boundPtyId)
      if (reattached) {
        return { state: 'attached', terminal: reattached }
      }
      clearPaneWindowTabState(paneKey)
      return { state: 'exited' }
    }
    const existingAttach = inFlightAttachByPaneKey.get(paneKey)
    if (existingAttach) {
      return existingAttach
    }
    const pendingAttach = spawnAndBindPane(request, paneKey, deps).finally(() => {
      if (inFlightAttachByPaneKey.get(paneKey) === pendingAttach) {
        inFlightAttachByPaneKey.delete(paneKey)
      }
    })
    inFlightAttachByPaneKey.set(paneKey, pendingAttach)
    return pendingAttach
  }
}
