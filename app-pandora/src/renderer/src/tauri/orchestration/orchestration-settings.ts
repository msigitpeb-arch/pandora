import { useEffect, useSyncExternalStore } from 'react'
import { coreCall, isTauriRuntime } from '../core/core-client'

export const ORCHESTRATION_ENABLED_KEY = 'orchestration.enabled'
export const ORCHESTRATION_MAX_WORKERS_KEY = 'orchestration.max_workers'
export const ORCHESTRATION_AUTO_ALLOW_SUBAGENTS_KEY = 'orchestration.auto_allow_subagents'
export const DEFAULT_ORCHESTRATION_ENABLED = false
export const DEFAULT_ORCHESTRATION_MAX_WORKERS = 3
export const DEFAULT_ORCHESTRATION_AUTO_ALLOW_SUBAGENTS = false
export const MIN_ORCHESTRATION_WORKERS = 1
export const MAX_ORCHESTRATION_WORKERS = 5

export type OrchestrationSettings = {
  enabled: boolean
  maxWorkers: number
  autoAllowSubagents: boolean
}

const DEFAULT_SNAPSHOT: OrchestrationSettings = {
  enabled: DEFAULT_ORCHESTRATION_ENABLED,
  maxWorkers: DEFAULT_ORCHESTRATION_MAX_WORKERS,
  autoAllowSubagents: DEFAULT_ORCHESTRATION_AUTO_ALLOW_SUBAGENTS
}

let snapshot: OrchestrationSettings = { ...DEFAULT_SNAPSHOT }
let loaded = false
let loadPromise: Promise<OrchestrationSettings> | null = null
const listeners = new Set<() => void>()

function emitChange(): void {
  for (const listener of listeners) {
    listener()
  }
}

export function clampOrchestrationMaxWorkers(value: unknown): number {
  const num = typeof value === 'string' ? Number(value.trim()) : Number(value)
  if (!Number.isFinite(num) || value === null || value === '') {
    return DEFAULT_ORCHESTRATION_MAX_WORKERS
  }
  return Math.min(MAX_ORCHESTRATION_WORKERS, Math.max(MIN_ORCHESTRATION_WORKERS, Math.round(num)))
}

function parseBoolValue(value: unknown, fallback: boolean): boolean {
  if (typeof value === 'boolean') return value
  if (value === 'true' || value === 1) return true
  if (value === 'false' || value === 0) return false
  return fallback
}

export function getOrchestrationSettingsSnapshot(): OrchestrationSettings {
  return snapshot
}

export async function loadOrchestrationSettings(): Promise<OrchestrationSettings> {
  if (!isTauriRuntime()) {
    return DEFAULT_SNAPSHOT
  }
  if (loadPromise) {
    return loadPromise
  }
  loadPromise = (async () => {
    try {
      const [enabledRes, maxWorkersRes, autoAllowRes] = await Promise.all([
        coreCall<{ value?: unknown }>('setting.get', { key: ORCHESTRATION_ENABLED_KEY }),
        coreCall<{ value?: unknown }>('setting.get', { key: ORCHESTRATION_MAX_WORKERS_KEY }),
        coreCall<{ value?: unknown }>('setting.get', {
          key: ORCHESTRATION_AUTO_ALLOW_SUBAGENTS_KEY
        })
      ])
      if (!loaded) {
        snapshot = {
          enabled: parseBoolValue(enabledRes?.value, DEFAULT_ORCHESTRATION_ENABLED),
          maxWorkers: clampOrchestrationMaxWorkers(maxWorkersRes?.value),
          autoAllowSubagents: parseBoolValue(
            autoAllowRes?.value,
            DEFAULT_ORCHESTRATION_AUTO_ALLOW_SUBAGENTS
          )
        }
        loaded = true
        emitChange()
      }
      return snapshot
    } catch {
      return snapshot
    } finally {
      loadPromise = null
    }
  })()
  return loadPromise
}

export async function setOrchestrationEnabled(enabled: boolean): Promise<OrchestrationSettings> {
  if (!isTauriRuntime()) {
    return DEFAULT_SNAPSHOT
  }
  const nextEnabled = Boolean(enabled)
  snapshot = { ...snapshot, enabled: nextEnabled }
  loaded = true
  emitChange()
  await coreCall('setting.set', { key: ORCHESTRATION_ENABLED_KEY, value: nextEnabled })
  return snapshot
}

export async function setOrchestrationMaxWorkers(
  maxWorkers: number
): Promise<OrchestrationSettings> {
  if (!isTauriRuntime()) {
    return DEFAULT_SNAPSHOT
  }
  const nextMaxWorkers = clampOrchestrationMaxWorkers(maxWorkers)
  snapshot = { ...snapshot, maxWorkers: nextMaxWorkers }
  loaded = true
  emitChange()
  await coreCall('setting.set', { key: ORCHESTRATION_MAX_WORKERS_KEY, value: nextMaxWorkers })
  return snapshot
}

export async function setOrchestrationAutoAllowSubagents(
  autoAllowSubagents: boolean
): Promise<OrchestrationSettings> {
  if (!isTauriRuntime()) {
    return DEFAULT_SNAPSHOT
  }
  const nextAutoAllow = Boolean(autoAllowSubagents)
  snapshot = { ...snapshot, autoAllowSubagents: nextAutoAllow }
  loaded = true
  emitChange()
  await coreCall('setting.set', {
    key: ORCHESTRATION_AUTO_ALLOW_SUBAGENTS_KEY,
    value: nextAutoAllow
  })
  return snapshot
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useOrchestrationSettings(): OrchestrationSettings & {
  loaded: boolean
  setEnabled: (enabled: boolean) => Promise<OrchestrationSettings>
  setMaxWorkers: (maxWorkers: number) => Promise<OrchestrationSettings>
  setAutoAllowSubagents: (autoAllowSubagents: boolean) => Promise<OrchestrationSettings>
} {
  const current = useSyncExternalStore(
    subscribe,
    getOrchestrationSettingsSnapshot,
    getOrchestrationSettingsSnapshot
  )

  useEffect(() => {
    if (!loaded && isTauriRuntime()) {
      void loadOrchestrationSettings()
    }
  }, [])

  return {
    ...current,
    loaded,
    setEnabled: setOrchestrationEnabled,
    setMaxWorkers: setOrchestrationMaxWorkers,
    setAutoAllowSubagents: setOrchestrationAutoAllowSubagents
  }
}

export function resetOrchestrationSettingsCacheForTest(): void {
  snapshot = { ...DEFAULT_SNAPSHOT }
  loaded = false
  loadPromise = null
  listeners.clear()
}
