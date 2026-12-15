import type { PtyApi } from '../../../../preload/api/terminal/pty-api'
import type { PaneAttachReply, PaneAttachRequest } from '../../../../shared/terminal/pty/lifecycle/pane-attach-reply'
import type { PtyListedSession } from '../../../../shared/terminal/pty/lifecycle/pty-listed-session'
import type { TerminalProcessInspection } from '../../../../shared/terminal/pty/lifecycle/terminal-process-inspection'
import { noopUnsubscribe } from '../../web/preload-api/web-storage'
import { coreCall, isTauriRuntime } from '../core/core-client'
import {
  launchAgentPane,
  resolveSpawnLaunchAgent,
  type PtySpawnOptions,
  type PtySpawnResult
} from './pty-agent-launch'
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
  const stream = createPtyStreamManager()

  function markPaneGone(id: string): void {
    clearBoundPaneByPtyId(id)
    stream.markPaneExited(id)
  }

  async function tryReattach(sessionId: string): Promise<PtySpawnResult | null> {
    const panes = await listPanes()
    const match = panes.find((p) => String(p.id) === sessionId && p.status === 'running')
    if (!match) return null
    const attached = await coreCall<{ scrollback: string }>('pane.attach', { id: match.id })
    const id = String(match.id)
    stream.trackActivePane(id)
    return {
      id,
      isReattach: true,
      snapshot: decodeBase64Text(attached.scrollback ?? ''),
      snapshotCols: match.cols,
      snapshotRows: match.rows
    }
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
        return launchAgent ? { ...reattached, launchAgent } : reattached
      }
    }
    if (launchAgent) {
      return launchAgentPane(
        { ...opts, launchAgent },
        {
          onSpawned: (id) => {
            stream.trackActivePane(id)
            stream.emitSpawned(id)
          }
        }
      )
    }

    const shell = opts.shellOverride?.trim() || resolveDefaultShell()
    const spawned = await coreCall<{ id: number }>('pane.spawn', {
      command: shell,
      args: [],
      ...(opts.cwd ? { cwd: opts.cwd } : {}),
      cols: opts.cols,
      rows: opts.rows
    })
    const id = String(spawned.id)
    if (opts.tabId && opts.leafId) {
      bindPanePtyId(`${opts.tabId}:${opts.leafId}`, id)
    }
    await coreCall<{ scrollback: string }>('pane.attach', { id: spawned.id })
    stream.trackActivePane(id)
    stream.emitSpawned(id)

    if (opts.command) {
      await coreCall('pane.write', { id: spawned.id, data: `${opts.command}\r` })
    }
    return { id }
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
    const cwd = pending?.cwd ?? extractWorktreePath(request.worktreeId)
    const spawnOpts: PtySpawnOptions = {
      cols: request.cols,
      rows: request.rows,
      worktreeId: request.worktreeId,
      tabId: request.tabId,
      leafId: request.leafId,
      ...(cwd ? { cwd } : {}),
      ...(pending?.shell ? { shellOverride: pending.shell } : {}),
      ...(pending?.command ? { command: pending.command } : {}),
      ...(pending?.env ? { env: pending.env } : {}),
      ...(pending?.envToDelete ? { envToDelete: pending.envToDelete } : {}),
      ...(pending?.launchAgent ? { launchAgent: pending.launchAgent } : {}),
      ...(pending?.startupCommandDelivery
        ? { startupCommandDelivery: pending.startupCommandDelivery }
        : {})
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
      if (!isTauriRuntime() || stream.isPaneExited(id)) return
      void coreCall('pane.write', { id: Number(id), data }).catch((err: unknown) => {
        if (isNoSuchPaneError(err)) {
          markPaneGone(id)
          return
        }
        console.error('[tauri-pty] write failed', err)
      })
    },
    writeAccepted: async (id, data) => {
      if (!isTauriRuntime() || stream.isPaneExited(id)) return false
      try {
        await coreCall('pane.write', { id: Number(id), data })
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
      if (!isTauriRuntime() || stream.isPaneExited(id)) return
      void coreCall('pane.resize', { id: Number(id), cols, rows }).catch((err: unknown) => {
        if (isNoSuchPaneError(err)) {
          markPaneGone(id)
          return
        }
        console.error('[tauri-pty] resize failed', err)
      })
    },
    kill: async (id, opts) => {
      clearBoundPaneByPtyId(id)
      if (!isTauriRuntime()) return
      stream.markPaneExited(id)
      const method = opts?.replaced || opts?.keepHistory ? 'pane.kill' : 'pane.remove'
      await coreCall(method, { id: Number(id) })
    },
    onData: stream.onData,
    onReplay: stream.onReplay,
    onExit: stream.onExit,
    onSpawned: stream.onSpawned,
    onDetached: () => noopUnsubscribe,
    onHeldInputRefused: () => noopUnsubscribe,
    onDeliveryResyncRequest: () => noopUnsubscribe,
    respondDeliveryResync: () => {},
    onSerializeBufferRequest: () => noopUnsubscribe,
    onClearBufferRequest: () => noopUnsubscribe,
    onResetInputModesRequest: () => noopUnsubscribe,
    onModelRestoreNeeded: () => noopUnsubscribe,
    onHiddenOutputActivity: () => noopUnsubscribe,
    onSideEffect: () => noopUnsubscribe,
    onWriteUnavailable: () => noopUnsubscribe,
    getSideEffectSnapshot: async () => null,
    ackData: () => {},
    rendererDispatcherReady: () => {},
    hasPty: async (id) => {
      const panes = await listPanes()
      return panes.some((p) => String(p.id) === id)
    },
    listSessions: async () => {
      const panes = await listPanes()
      return panes.filter((p) => p.status === 'running').map(toListedSession)
    },
    getGoneSessionIds: async (ids) => {
      if (!isTauriRuntime()) return []
      const panes = await listPanes()
      const running = new Set(panes.filter((p) => p.status === 'running').map((p) => String(p.id)))
      return ids.filter((id) => !running.has(id))
    },
    getCwd: async (id) => {
      const panes = await listPanes()
      return panes.find((p) => String(p.id) === id)?.cwd ?? ''
    },
    getSize: async (id) => {
      const panes = await listPanes()
      const pane = panes.find((p) => String(p.id) === id)
      return pane ? { cols: pane.cols, rows: pane.rows } : null
    },
    hasChildProcesses: async () => false,
    getForegroundProcess: async () => null,
    inspectProcess: async (): Promise<TerminalProcessInspection> => ({
      foregroundProcess: null,
      hasChildProcesses: false
    }),
    confirmForegroundProcess: async () => null,
    getAuthoritativeBufferSnapshotCapabilities: async (ids) =>
      ids.map((id) => ({ id, authoritative: false })),
    getMainBufferSnapshot: async () => null,
    sleepAdmitted: async () => ({ admitted: false, terminalHandle: null }),
    reportRendererSerializerReady: async () => undefined,
    openedBeforeClaudeAccounts: async () => false,
    claudeDiffPanelMayAutoOpen: async () => false,
    readNewerDaemonHeldScreen: async () => null,
    declarePendingPaneSerializer: async () => 0,
    settlePaneSerializer: async () => undefined,
    clearPendingPaneSerializer: async () => undefined,
    getTerminalAttention: async () => ({}),
    signal: () => {},
    clearBuffer: () => {},
    claimViewport: () => {},
    reportGeometry: () => {},
    setActiveRendererPty: () => {},
    setRendererPtyVisible: () => {},
    setHiddenRendererPty: () => {},
    setPtyDeliveryInterest: () => {},
    noteUserInput: () => {},
    ackColdRestore: () => {},
    ackHiddenOutputRestoreApplied: () => {},
    cancelRunningWorkCheck: () => {},
    resetInputModes: () => {},
    getPtyDataListenerCount: () => 0,
    publishTerminalViewAttributes: () => {},
    management: {
      asyncIoHealth: async () => ({ state: 'unsupported' })
    } as Partial<PtyApi['management']> as PtyApi['management']
  }

  return api
}
