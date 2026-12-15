import { invoke } from '@tauri-apps/api/core'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'

export interface CoreEvent<T = Record<string, unknown>> {
  v: number
  topic: string
  data: T
}

type EventCallback = (data: Record<string, unknown>) => void

let connectPromise: Promise<unknown> | null = null
const listenersByTopic = new Map<string, Set<EventCallback>>()
let unlistenPromise: Promise<UnlistenFn> | null = null
let activeListeners = 0

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

async function ensureConnected(): Promise<void> {
  if (!connectPromise) {
    connectPromise = invoke('core_connect').catch((err: unknown) => {
      connectPromise = null
      throw err
    })
  }
  await connectPromise
}

export async function coreCall<T = unknown>(
  method: string,
  params: Record<string, unknown> = {}
): Promise<T> {
  if (!isTauriRuntime()) {
    throw new Error('Tauri runtime tidak tersedia')
  }
  await ensureConnected()
  return invoke<T>('core_call', { method, params })
}

function dispatchCoreEvent(event: CoreEvent): void {
  const callbacks = listenersByTopic.get(event.topic)
  if (!callbacks) return
  for (const cb of callbacks) {
    cb(event.data ?? {})
  }
}

function ensureListening(): void {
  if (unlistenPromise || !isTauriRuntime()) return
  unlistenPromise = listen<CoreEvent>('core-event', (ev) => {
    if (ev.payload) {
      dispatchCoreEvent(ev.payload)
    }
  }).then((unlisten) => {
    if (activeListeners === 0) {
      unlisten()
      unlistenPromise = null
    }
    return unlisten
  })
}

export function onCoreEvent<T = Record<string, unknown>>(
  topic: string,
  cb: (data: T) => void
): () => void {
  if (!isTauriRuntime()) {
    return () => {}
  }
  let set = listenersByTopic.get(topic)
  if (!set) {
    set = new Set()
    listenersByTopic.set(topic, set)
  }
  const wrapped: EventCallback = (data) => cb(data as T)
  set.add(wrapped)
  activeListeners += 1
  ensureListening()

  return () => {
    const current = listenersByTopic.get(topic)
    if (!current || !current.delete(wrapped)) return
    if (current.size === 0) {
      listenersByTopic.delete(topic)
    }
    activeListeners = Math.max(0, activeListeners - 1)
    if (activeListeners === 0 && unlistenPromise) {
      const pending = unlistenPromise
      unlistenPromise = null
      void pending.then((unlisten) => unlisten())
    }
  }
}
