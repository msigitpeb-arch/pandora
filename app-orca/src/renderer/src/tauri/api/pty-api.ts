import type { PtyApi } from '../../../../preload/api/terminal/pty-api'
import type { PaneAttachReply, PaneAttachRequest } from '../../../../shared/terminal/pty/lifecycle/pane-attach-reply'
import type { PtyListedSession } from '../../../../shared/terminal/pty/lifecycle/pty-listed-session'
import { coreCall, isTauriRuntime } from '../core/core-client'
import {
  launchAgentPane,
  resolveSpawnLaunchAgent,
  type PtySpawnOptions,
  type PtySpawnResult
} from './pty-agent-launch'
import { createTauriPtyStubs } from './pty-api-stubs'
import { buildRestartAgentLaunch, createPtyRecoveryManager } from './pty-recovery'
import { createPtyStreamManager, decodeBase64Text } from './pty-stream'
import {
  bindPanePtyId,
  clearBoundPaneByPtyId,
  clearPaneWindowTabState,
  consumePendingWindowTabStart,
  getBoundPanePtyId
} from './pty-window-tab-registry'

interface CorePaneInfo {
  id: number
  command: string
  args: string[]
  cwd: string | null
  cols: number
  rows: number
  status: 'running' | { exited: { code: number | null } }
}

function extractWorktreePath(worktreeId: string): string | undefined {
  const sep = worktreeId.indexOf('::')
  if (sep < 0) return undefined
  const path = worktreeId.slice(sep + 2)
  return path.length > 0 ? path : undefined
}

function resolveDefaultShell(): string {
  if (typeof navigator !== 'undefined') {
    const ua = navigator.userAgent ?? ''
    const plat = navigator.platform ?? ''
    if (ua.includes('Windows') || plat.toLowerCase().includes('win')) {
      return 'powershell.exe'
    }
  }
  return '/bin/bash'
}

async function listPanes(): Promise<CorePaneInfo[]> {
  if (!isTauriRuntime()) return []
  return coreCall<CorePaneInfo[]>('pane.list', {})
}

function toListedSession(pane: CorePaneInfo): PtyListedSession {
  return {
    id: String(pane.id),
    cwd: pane.cwd ?? '',
    title: pane.command,
    agentOwnership: 'unknown'
  }
}

function isNoSuchPaneError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err)
  return /no such pane/i.test(message)
}

export function createTauriPtyApi(): Partial<PtyApi> {
  let recovery!: ReturnType<typeof createPtyRecoveryManager>
  const stream = createPtyStreamManager({
    resolveRendererId: (coreId) => recovery.resolveRendererPtyId(coreId),
    onCorePaneExited: (coreId, rendererId) => {
      clearBoundPaneByPtyId(coreId)
      if (rendererId !== coreId) {
        clearBoundPaneByPtyId(rendererId)
      }
      recovery.untrackByAnyId(coreId)
    }
  })
  recovery = createPtyRecoveryManager({ stream, resolveDefaultShell })
  stream.setReconnectHandler(() => recovery.recoverAllActivePanes())

  function markPaneGone(id: string): void {
    const coreId = recovery.resolveCorePtyId(id)
    clearBoundPaneByPtyId(id)
    if (coreId !== id) {
      clearBoundPaneByPtyId(coreId)
    }
    recovery.untrackByAnyId(id)
    stream.markPaneExited(id)
    if (coreId !== id) {
      stream.markPaneExited(coreId)
    }
  }

  async function tryReattach(sessionId: string): Promise<PtySpawnResult | null> {
    const resolvedId = recovery.resolveCorePtyId(sessionId)
    const panes = await listPanes()
    const match = panes.find((p) => String(p.id) === resolvedId && p.status === 'running')
    if (!match) return null
    const attached = await coreCall<{ scrollback: string }>('pane.attach', { id: match.id })
    const id = String(match.id)
    recovery.promoteRendererId(sessionId, id)
    stream.trackActivePane(id)
    return {
      id,
      isReattach: true,
      snapshot: decodeBase64Text(attached.scrollback ?? ''),
      snapshotCols: match.cols,
      snapshotRows: match.rows
    }
  }

  async function spawnShellPane(opts: PtySpawnOptions): Promise<PtySpawnResult> {
    const shell = opts.shellOverride?.trim() || resolveDefaultShell()
    const spawned = await coreCall<{ id: number }>('pane.spawn', {
      command: shell,
      args: [],
      ...(opts.cwd ? { cwd: opts.cwd } : {}),
      cols: opts.cols,
      rows: opts.rows
    })
    const id = String(spawned.id)
    const paneKey = opts.tabId && opts.leafId ? `${opts.tabId}:${opts.leafId}` : undefined
    if (paneKey) {
      bindPanePtyId(paneKey, id)
    }
    await coreCall<{ scrollback: string }>('pane.attach', { id: spawned.id })
    recovery.trackPane({
      rendererId: id,
      coreId: id,
      ...(paneKey ? { paneKey } : {}),
      kind: 'shell',
      ...(opts.cwd ? { cwd: opts.cwd } : {}),
      cols: opts.cols,
      rows: opts.rows,
      ...(opts.shellOverride ? { shellOverride: opts.shellOverride } : {})
    })
    stream.trackActivePane(id)
    stream.emitSpawned(id)
    if (opts.command) {
      await coreCall('pane.write', { id: spawned.id, data: `${opts.command}\r` })
    }
    return { id }
  }

  async function spawn(opts: PtySpawnOptions): Promise<PtySpawnResult> {
    if (!isTauriRuntime()) {
      throw new Error('Terminal PTY tidak tersedia di luar Tauri')
    }
    const launchAgent = resolveSpawnLaunchAgent(opts)
    if (opts.sessionId) {
      const reattached = await tryReattach(opts.sessionId)
      if (reattached) {
        if (opts.tabId && opts.leafId) {
          bindPanePtyId(`${opts.tabId}:${opts.leafId}`, reattached.id)
        }
        recovery.ensureTrackedFromSpawn(reattached.id, opts, launchAgent)
        return launchAgent ? { ...reattached, launchAgent } : reattached
      }
      if (launchAgent) {
        return recovery.resumeOrFailColdStartAgent(opts, launchAgent)
      }
    }
    if (launchAgent) {
      return launchAgentPane(
        { ...opts, launchAgent },
        {
          onSpawned: (id, extracted) => {
            const paneKey = opts.tabId && opts.leafId ? `${opts.tabId}:${opts.leafId}` : undefined
            recovery.trackPane({
              rendererId: id,
              coreId: id,
              ...(paneKey ? { paneKey } : {}),
              kind: 'agent',
              ...(opts.cwd ? { cwd: opts.cwd } : {}),
              cols: opts.cols,
              rows: opts.rows,
              launchAgent,
              ...extracted
            })
            stream.trackActivePane(id)
            stream.emitSpawned(id)
          }
        }
      )
    }
    return spawnShellPane(opts)
  }

  async function attachPane(request: PaneAttachRequest): Promise<PaneAttachReply<PtySpawnResult>> {
    const paneKey = `${request.tabId}:${request.leafId}`
    const boundPtyId = getBoundPanePtyId(paneKey)
    if (boundPtyId) {
      const reattached = await tryReattach(boundPtyId)
      if (reattached) {
        return { state: 'attached', terminal: reattached }
      }
      clearPaneWindowTabState(paneKey)
      return { state: 'exited' }
    }
    const pending = consumePendingWindowTabStart(paneKey)
    const restartFallback = !pending ? recovery.consumePendingRestart(paneKey) : undefined
    const cwd = pending?.cwd ?? restartFallback?.cwd ?? extractWorktreePath(request.worktreeId)
    const spawnOpts: PtySpawnOptions = {
      cols: request.cols,
      rows: request.rows,
      worktreeId: request.worktreeId,
      tabId: request.tabId,
      leafId: request.leafId,
      ...(cwd ? { cwd } : {}),
      ...(pending?.shell
        ? { shellOverride: pending.shell }
        : restartFallback?.shellOverride
          ? { shellOverride: restartFallback.shellOverride }
          : {}),
      ...(pending?.command ? { command: pending.command } : {}),
      ...(pending?.env ? { env: pending.env } : {}),
      ...(pending?.envToDelete ? { envToDelete: pending.envToDelete } : {}),
      ...(pending?.launchAgent
        ? { launchAgent: pending.launchAgent }
        : restartFallback?.launchAgent
          ? { launchAgent: restartFallback.launchAgent }
          : {}),
      ...(pending?.agentLaunch ? { agentLaunch: pending.agentLaunch } : {}),
      ...(pending?.startupCommandDelivery
        ? { startupCommandDelivery: pending.startupCommandDelivery }
        : {}),
      ...(restartFallback ? buildRestartAgentLaunch(restartFallback, request.worktreeId) : {})
    }
    const spawnImpl =
      typeof window !== 'undefined' && window.api?.pty?.spawn
        ? window.api.pty.spawn
        : (api.spawn ?? spawn)
    const terminal = await spawnImpl(spawnOpts)
    bindPanePtyId(paneKey, terminal.id)
    return { state: 'attached', terminal }
  }

  const api: Partial<PtyApi> = {
    spawn,
    attachPane,
    write: (id, data) => {
      const coreId = recovery.resolveCorePtyId(id)
      if (!isTauriRuntime() || stream.isPaneExited(id) || stream.isPaneExited(coreId)) return
      void coreCall('pane.write', { id: Number(coreId), data }).catch((err: unknown) => {
        if (isNoSuchPaneError(err)) {
          markPaneGone(id)
          return
        }
        console.error('[tauri-pty] write failed', err)
      })
    },
    writeAccepted: async (id, data) => {
      const coreId = recovery.resolveCorePtyId(id)
      if (!isTauriRuntime() || stream.isPaneExited(id) || stream.isPaneExited(coreId)) return false
      try {
        await coreCall('pane.write', { id: Number(coreId), data })
        return true
      } catch (err: unknown) {
        if (isNoSuchPaneError(err)) {
          markPaneGone(id)
          return false
        }
        console.error('[tauri-pty] write failed', err)
        return false
      }
    },
    resize: (id, cols, rows) => {
      const coreId = recovery.resolveCorePtyId(id)
      if (!isTauriRuntime() || stream.isPaneExited(id) || stream.isPaneExited(coreId)) return
      recovery.updatePaneSize(id, cols, rows)
      void coreCall('pane.resize', { id: Number(coreId), cols, rows }).catch((err: unknown) => {
        if (isNoSuchPaneError(err)) {
          markPaneGone(id)
          return
        }
        console.error('[tauri-pty] resize failed', err)
      })
    },
    kill: async (id, opts) => {
      const coreId = recovery.resolveCorePtyId(id)
      clearBoundPaneByPtyId(id)
      if (coreId !== id) {
        clearBoundPaneByPtyId(coreId)
      }
      recovery.untrackByAnyId(id)
      if (!isTauriRuntime()) return
      stream.markPaneExited(id)
      if (coreId !== id) {
        stream.markPaneExited(coreId)
      }
      const method = opts?.replaced || opts?.keepHistory ? 'pane.kill' : 'pane.remove'
      await coreCall(method, { id: Number(coreId) })
    },
    ...createTauriPtyStubs(),
    onData: stream.onData,
    onReplay: stream.onReplay,
    onExit: stream.onExit,
    onSpawned: stream.onSpawned,
    hasPty: async (id) => {
      const panes = await listPanes()
      const target = recovery.resolveCorePtyId(id)
      return panes.some((p) => String(p.id) === target)
    },
    listSessions: async () => {
      const panes = await listPanes()
      return panes.filter((p) => p.status === 'running').map(toListedSession)
    },
    getGoneSessionIds: async (ids) => {
      if (!isTauriRuntime()) return []
      const panes = await listPanes()
      const running = new Set(panes.filter((p) => p.status === 'running').map((p) => String(p.id)))
      return ids.filter((id) => !running.has(recovery.resolveCorePtyId(id)))
    },
    getCwd: async (id) => {
      const panes = await listPanes()
      const target = recovery.resolveCorePtyId(id)
      return panes.find((p) => String(p.id) === target)?.cwd ?? ''
    },
    getSize: async (id) => {
      const panes = await listPanes()
      const target = recovery.resolveCorePtyId(id)
      const pane = panes.find((p) => String(p.id) === target)
      return pane ? { cols: pane.cols, rows: pane.rows } : null
    }
  }

  return api
}
