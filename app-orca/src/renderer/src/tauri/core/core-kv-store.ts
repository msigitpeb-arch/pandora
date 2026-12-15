import { cloneJson, readJson, writeJson } from '../../web/preload-api/web-storage'
import { coreCall, isTauriRuntime } from './core-client'

export const CORE_KV_KEYS = {
  SETTINGS: 'orca.settings',
  UI: 'orca.ui',
  SESSION: 'orca.workspaceSession',
  ONBOARDING: 'orca.onboarding',
  KEYBINDINGS: 'orca.keybindings'
} as const

const cache = new Map<string, unknown>()
const writeChains = new Map<string, Promise<void>>()

function parseStoredValue<T>(raw: unknown, fallback: T): T | null {
  if (raw === null || raw === undefined || raw === '') {
    return null
  }
  try {
    const parsed = typeof raw === 'string' ? (JSON.parse(raw) as unknown) : raw
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return { ...cloneJson(fallback), ...(parsed as Record<string, unknown>) } as T
    }
    return parsed as T
  } catch {
    return null
  }
}

export async function hydrateCoreKv<T>(
  coreKey: string,
  legacyStorageKey: string,
  fallback: T
): Promise<T> {
  if (!isTauriRuntime()) {
    return readJson(legacyStorageKey, fallback)
  }
  try {
    const res = await coreCall<{ value?: unknown }>('setting.get', { key: coreKey })
    const fromCore = parseStoredValue(res?.value, fallback)
    if (fromCore !== null) {
      cache.set(coreKey, cloneJson(fromCore))
      return cloneJson(fromCore)
    }
  } catch {
    // Fall through to legacy migration / fallback when core read fails.
  }

  const legacyRaw =
    typeof window !== 'undefined' ? window.localStorage.getItem(legacyStorageKey) : null
  const fromLegacy = parseStoredValue(legacyRaw, fallback)
  if (fromLegacy !== null) {
    cache.set(coreKey, cloneJson(fromLegacy))
    await writeCoreKv(coreKey, legacyStorageKey, fromLegacy).catch(() => undefined)
    return cloneJson(fromLegacy)
  }

  const initial = cloneJson(fallback)
  cache.set(coreKey, cloneJson(initial))
  return initial
}

export function readCoreKvSync<T>(coreKey: string, legacyStorageKey: string, fallback: T): T {
  if (!isTauriRuntime()) {
    return readJson(legacyStorageKey, fallback)
  }
  if (cache.has(coreKey)) {
    return cloneJson(cache.get(coreKey) as T)
  }
  return cloneJson(fallback)
}

export async function readCoreKv<T>(
  coreKey: string,
  legacyStorageKey: string,
  fallback: T
): Promise<T> {
  if (!isTauriRuntime()) {
    return readJson(legacyStorageKey, fallback)
  }
  if (cache.has(coreKey)) {
    return cloneJson(cache.get(coreKey) as T)
  }
  return hydrateCoreKv(coreKey, legacyStorageKey, fallback)
}

export function writeCoreKv<T>(coreKey: string, legacyStorageKey: string, value: T): Promise<void> {
  if (!isTauriRuntime()) {
    writeJson(legacyStorageKey, value)
    return Promise.resolve()
  }
  const snapshot = cloneJson(value)
  cache.set(coreKey, snapshot)
  const previous = writeChains.get(coreKey) ?? Promise.resolve()
  const next = previous
    .catch(() => undefined)
    .then(async () => {
      await coreCall('setting.set', { key: coreKey, value: JSON.stringify(snapshot) })
    })
  writeChains.set(coreKey, next)
  return next
}

export function hasCoreKvCached(coreKey: string): boolean {
  return cache.has(coreKey)
}

export function clearCoreKvCache(): void {
  cache.clear()
  writeChains.clear()
}
