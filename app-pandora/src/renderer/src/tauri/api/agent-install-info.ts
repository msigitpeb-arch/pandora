import { useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { toast } from 'sonner'
import { refreshLocalStructuredAgentsRoster } from '../agent-session/claude-chat-mode'
import { coreCall, isTauriRuntime } from '../core/core-client'
import type { CoreAgentId } from './tauri-agent-catalog'

export interface AgentCliInstallInfo {
  installed: boolean
  version: string | null
  path: string | null
  bundledApp?: string
}

export interface DesktopAppInstallInfo {
  name: string
  installed: boolean
  version?: string
  path?: string
}

export interface AgentModelsSyncInfo {
  count: number
  syncedAtUnix?: number
  source: string
  updateHint?: string
}

export interface AgentInstallInfo {
  id: string
  cli: AgentCliInstallInfo
  desktopApps: DesktopAppInstallInfo[]
  models: AgentModelsSyncInfo
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function asOptionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

function mapDesktopApp(raw: unknown): DesktopAppInstallInfo | null {
  if (!isRecord(raw) || typeof raw.name !== 'string') return null
  return {
    name: raw.name,
    installed: raw.installed === true,
    version: asOptionalString(raw.version),
    path: asOptionalString(raw.path)
  }
}

export function mapAgentInstallInfoResponse(raw: unknown): AgentInstallInfo[] {
  if (!Array.isArray(raw)) return []
  const out: AgentInstallInfo[] = []
  for (const item of raw) {
    if (!isRecord(item) || typeof item.id !== 'string') continue
    const cliRaw = isRecord(item.cli) ? item.cli : {}
    const modelsRaw = isRecord(item.models) ? item.models : {}
    const appsRaw = Array.isArray(item.desktop_apps) ? item.desktop_apps : []
    out.push({
      id: item.id,
      cli: {
        installed: cliRaw.installed === true,
        version: typeof cliRaw.version === 'string' ? cliRaw.version : null,
        path: typeof cliRaw.path === 'string' ? cliRaw.path : null,
        bundledApp: asOptionalString(cliRaw.bundled_app)
      },
      desktopApps: appsRaw.map(mapDesktopApp).filter((a): a is DesktopAppInstallInfo => a !== null),
      models: {
        count: typeof modelsRaw.count === 'number' ? modelsRaw.count : 0,
        syncedAtUnix:
          typeof modelsRaw.synced_at_unix === 'number' ? modelsRaw.synced_at_unix : undefined,
        source: typeof modelsRaw.source === 'string' ? modelsRaw.source : 'builtin',
        updateHint: asOptionalString(modelsRaw.update_hint)
      }
    })
  }
  return out
}

export async function fetchAgentInstallInfo(): Promise<AgentInstallInfo[]> {
  if (!isTauriRuntime()) return []
  const raw = await coreCall<unknown>('agent.install_info', {})
  return mapAgentInstallInfoResponse(raw)
}

export async function refreshAgentModels(agentId?: string): Promise<void> {
  if (!isTauriRuntime()) return
  await coreCall('agent.refresh_models', agentId ? { agent_id: agentId } : {})
}

export function formatSyncErrorMessage(error: unknown): string {
  if (typeof error === 'string' && error.length > 0) return error
  if (error instanceof Error && error.message.length > 0) return error.message
  if (isRecord(error) && typeof error.message === 'string' && error.message.length > 0) {
    return error.message
  }
  return 'Failed to sync agent models'
}

export async function refreshAllAgentModels(): Promise<void> {
  if (!isTauriRuntime()) return
  try {
    await refreshAgentModels()
    await reloadAgentInstallInfo()
    await refreshLocalStructuredAgentsRoster()
  } catch (error) {
    const message = formatSyncErrorMessage(error)
    toast.error(`Sync failed: ${message}`)
    console.warn('[agent-install-info] failed to refresh agent models', error)
  }
}

export async function openDesktopApp(path: string): Promise<void> {
  if (!isTauriRuntime()) return
  await invoke('open_desktop_app', { path })
}

export function formatRelativeSyncTime(syncedAtUnix: number, nowMs = Date.now()): string {
  const diffSecs = Math.max(0, Math.floor(nowMs / 1000) - syncedAtUnix)
  if (diffSecs < 60) return 'just now'
  const mins = Math.floor(diffSecs / 60)
  if (mins < 60) return `${mins}m ago`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  return `${days}d ago`
}

let cachedList: AgentInstallInfo[] | null = null
let inflightFetch: Promise<AgentInstallInfo[]> | null = null
const listeners = new Set<(list: AgentInstallInfo[]) => void>()

function notifyListeners(list: AgentInstallInfo[]): void {
  cachedList = list
  for (const listener of listeners) {
    listener(list)
  }
}

export async function reloadAgentInstallInfo(): Promise<AgentInstallInfo[]> {
  if (!isTauriRuntime()) return []
  if (inflightFetch) return inflightFetch
  inflightFetch = fetchAgentInstallInfo()
    .then((list) => {
      notifyListeners(list)
      return list
    })
    .finally(() => {
      inflightFetch = null
    })
  return inflightFetch
}

export function clearAgentInstallInfoCache(): void {
  cachedList = null
  inflightFetch = null
}

export function useAgentInstallInfo(coreId: CoreAgentId | null): AgentInstallInfo | null {
  const [list, setList] = useState<AgentInstallInfo[] | null>(() => cachedList)

  useEffect(() => {
    if (!isTauriRuntime() || !coreId) return
    const onUpdate = (next: AgentInstallInfo[]): void => setList(next)
    listeners.add(onUpdate)
    if (cachedList !== null) {
      setList(cachedList)
    } else {
      void reloadAgentInstallInfo().catch(() => {})
    }
    return () => {
      listeners.delete(onUpdate)
    }
  }, [coreId])

  if (!coreId || !list) return null
  return list.find((item) => item.id === coreId) ?? null
}
