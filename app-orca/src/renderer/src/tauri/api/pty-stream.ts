import type { PtyStreamEventsApi } from '../../../../preload/api/terminal/pty-stream-events-api'
import { noopUnsubscribe } from '../../web/preload-api/web-storage'
import { coreCall, isTauriRuntime, onCoreEvent, onCoreReconnect } from '../core/core-client'

type DataCallback = Parameters<PtyStreamEventsApi['onData']>[0]
type ExitCallback = Parameters<PtyStreamEventsApi['onExit']>[0]
type ReplayCallback = Parameters<PtyStreamEventsApi['onReplay']>[0]
type SpawnedCallback = Parameters<PtyStreamEventsApi['onSpawned']>[0]

export function decodeBase64Bytes(b64: string): Uint8Array {
  if (!b64) return new Uint8Array(0)
  const bin = atob(b64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i)
  }
  return bytes
}

export function decodeBase64Text(b64: string): string {
  return new TextDecoder('utf-8').decode(decodeBase64Bytes(b64))
}

export interface PtyStreamHooks {
  resolveRendererId?: (coreId: string) => string
  onCorePaneExited?: (coreId: string, rendererId: string) => void
}

export interface PtyStreamManager {
  trackActivePane: (id: string) => void
  untrackPane: (id: string) => void
  markPaneExited: (id: string) => void
  isPaneExited: (id: string) => boolean
  replaceActivePaneId: (oldCoreId: string, newCoreId: string) => void
  getActivePaneIds: () => string[]
  setReconnectHandler: (handler: () => void) => void
  emitData: (id: string, data: string) => void
  emitExit: (ev: { id: string; code: number; reason?: 'core-restart' }) => void
  emitSpawned: (id: string) => void
  onData: PtyStreamEventsApi['onData']
  onReplay: PtyStreamEventsApi['onReplay']
  onExit: PtyStreamEventsApi['onExit']
  onSpawned: PtyStreamEventsApi['onSpawned']
}

export function createPtyStreamManager(hooks?: PtyStreamHooks): PtyStreamManager {
  const decoders = new Map<string, TextDecoder>()
  const seqByPane = new Map<string, number>()
  const activePanes = new Set<string>()
  const exitedPanes = new Set<string>()
  const dataListeners = new Set<DataCallback>()
  const exitListeners = new Set<ExitCallback>()
  const replayListeners = new Set<ReplayCallback>()
  const spawnedListeners = new Set<SpawnedCallback>()
  let unsubDataCore: (() => void) | null = null
  let unsubExitCore: (() => void) | null = null
  let reconnectBound = false
  let customReconnectHandler: (() => void) | null = null

  function reattachActivePanes(): void {
    if (customReconnectHandler) {
      customReconnectHandler()
      return
    }
    for (const id of activePanes) {
      void coreCall('pane.attach', { id: Number(id) }).catch(() => {
        activePanes.delete(id)
      })
    }
  }

  function ensureReconnectHook(): void {
    if (reconnectBound || !isTauriRuntime()) return
    reconnectBound = true
    onCoreReconnect(reattachActivePanes)
    onCoreEvent('core_disconnected', () => {})
  }

  function setReconnectHandler(handler: () => void): void {
    customReconnectHandler = handler
    ensureReconnectHook()
  }

  function trackActivePane(id: string): void {
    exitedPanes.delete(id)
    activePanes.add(id)
    ensureReconnectHook()
  }

  function untrackPane(id: string): void {
    activePanes.delete(id)
    decoders.delete(id)
    seqByPane.delete(id)
  }

  function replaceActivePaneId(oldCoreId: string, newCoreId: string): void {
    activePanes.delete(oldCoreId)
    exitedPanes.delete(newCoreId)
    activePanes.add(newCoreId)
    const rendererId = hooks?.resolveRendererId ? hooks.resolveRendererId(newCoreId) : newCoreId
    decoders.delete(rendererId)
    exitedPanes.delete(rendererId)
  }

  function getActivePaneIds(): string[] {
    return [...activePanes]
  }

  function markPaneExited(id: string): void {
    exitedPanes.add(id)
    untrackPane(id)
  }

  function isPaneExited(id: string): boolean {
    return exitedPanes.has(id)
  }

  function emitData(id: string, data: string): void {
    const seq = (seqByPane.get(id) ?? 0) + 1
    seqByPane.set(id, seq)
    for (const cb of dataListeners) {
      cb({ id, data, seq })
    }
  }

  function emitExit(ev: { id: string; code: number; reason?: 'core-restart' }): void {
    for (const cb of exitListeners) {
      cb(ev)
    }
  }

  function emitSpawned(id: string): void {
    for (const cb of spawnedListeners) {
      cb({ id })
    }
  }

  function handlePaneOutput(ev: { id?: number | string; data?: string }): void {
    if (ev.id === undefined || ev.id === null) return
    const coreId = String(ev.id)
    const id = hooks?.resolveRendererId ? hooks.resolveRendererId(coreId) : coreId
    let decoder = decoders.get(id)
    if (!decoder) {
      decoder = new TextDecoder('utf-8')
      decoders.set(id, decoder)
    }
    const data = decoder.decode(decodeBase64Bytes(ev.data ?? ''), { stream: true })
    emitData(id, data)
  }

  function handlePaneExited(ev: { id?: number | string; code?: number | null }): void {
    if (ev.id === undefined || ev.id === null) return
    const coreId = String(ev.id)
    const id = hooks?.resolveRendererId ? hooks.resolveRendererId(coreId) : coreId
    markPaneExited(coreId)
    if (id !== coreId) {
      markPaneExited(id)
    }
    hooks?.onCorePaneExited?.(coreId, id)
    const code = typeof ev.code === 'number' ? ev.code : 0
    emitExit({ id, code })
  }

  function onData(cb: DataCallback): () => void {
    if (!isTauriRuntime()) return noopUnsubscribe
    dataListeners.add(cb)
    if (!unsubDataCore) {
      unsubDataCore = onCoreEvent<{ id?: number | string; data?: string }>(
        'pane_output',
        handlePaneOutput
      )
    }
    return () => {
      dataListeners.delete(cb)
      if (dataListeners.size === 0 && unsubDataCore) {
        unsubDataCore()
        unsubDataCore = null
      }
    }
  }

  function onReplay(cb: ReplayCallback): () => void {
    if (!isTauriRuntime()) return noopUnsubscribe
    replayListeners.add(cb)
    return () => {
      replayListeners.delete(cb)
    }
  }

  function onExit(cb: ExitCallback): () => void {
    if (!isTauriRuntime()) return noopUnsubscribe
    exitListeners.add(cb)
    if (!unsubExitCore) {
      unsubExitCore = onCoreEvent<{ id?: number | string; code?: number | null }>(
        'pane_exited',
        handlePaneExited
      )
    }
    return () => {
      exitListeners.delete(cb)
      if (exitListeners.size === 0 && unsubExitCore) {
        unsubExitCore()
        unsubExitCore = null
      }
    }
  }

  function onSpawned(cb: SpawnedCallback): () => void {
    if (!isTauriRuntime()) return noopUnsubscribe
    spawnedListeners.add(cb)
    return () => {
      spawnedListeners.delete(cb)
    }
  }

  return {
    trackActivePane,
    untrackPane,
    markPaneExited,
    isPaneExited,
    replaceActivePaneId,
    getActivePaneIds,
    setReconnectHandler,
    emitData,
    emitExit,
    emitSpawned,
    onData,
    onReplay,
    onExit,
    onSpawned
  }
}
