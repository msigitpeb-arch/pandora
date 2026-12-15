import { coreCall, isTauriRuntime } from './core-client'

export const META_KEYS = {
  REPOS: 'orca.repoMeta',
  WORKTREES: 'orca.worktreeMeta',
  PROJECT_GROUPS: 'orca.projectGroups'
} as const

export type MetaKey = (typeof META_KEYS)[keyof typeof META_KEYS]

const cache = new Map<string, unknown>()
const writeChains = new Map<string, Promise<unknown>>()

function cloneValue<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function parseSettingValue<T>(raw: unknown, fallback: T): T {
  if (raw === null || raw === undefined || raw === '') {
    return cloneValue(fallback)
  }
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw) as T
    } catch {
      return cloneValue(fallback)
    }
  }
  if (typeof raw === 'object') {
    return raw as T
  }
  return cloneValue(fallback)
}

export async function readMetaBlob<T>(key: MetaKey, fallback: T): Promise<T> {
  if (!isTauriRuntime()) {
    return cloneValue(fallback)
  }
  if (cache.has(key)) {
    return cloneValue(cache.get(key) as T)
  }
  try {
    const res = await coreCall<{ value?: unknown }>('setting.get', { key })
    const parsed = parseSettingValue(res?.value, fallback)
    cache.set(key, parsed)
    return cloneValue(parsed)
  } catch {
    return cloneValue(fallback)
  }
}

export async function updateMetaBlob<T>(
  key: MetaKey,
  fallback: T,
  updater: (current: T) => T
): Promise<T> {
  if (!isTauriRuntime()) {
    return updater(cloneValue(fallback))
  }
  const previous = writeChains.get(key) ?? Promise.resolve()
  const nextPromise = previous
    .catch(() => undefined)
    .then(async () => {
      const current = await readMetaBlob(key, fallback)
      const next = updater(current)
      cache.set(key, cloneValue(next))
      await coreCall('setting.set', { key, value: JSON.stringify(next) })
      return next
    })
  writeChains.set(key, nextPromise)
  return nextPromise
}

export function clearMetaStoreCache(): void {
  cache.clear()
  writeChains.clear()
}
