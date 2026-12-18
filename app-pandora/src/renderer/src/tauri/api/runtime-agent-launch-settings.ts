import type { PreloadApi } from '../../../../preload/api-types'
import {
  agentLaunchSettingsMutationUpdates,
  projectAgentLaunchSettings,
  type AgentLaunchSettingsMutation
} from '../../../../shared/agent-launch/choices/agent-launch-settings'
import type { AgentSessionModelCatalogResult } from '../../../../shared/agent-session/agent-session-model-catalog-wire'
import type { AgentSessionModelOption } from '../../../../shared/agent-session/options/model-catalog/agent-session-model-option'
import type { RuntimeRpcResponse } from '../../../../shared/remote-runtime/rpc/runtime-rpc-envelope'
import { coreCall, isTauriRuntime } from '../core/core-client'
import { toCoreAgentId } from './tauri-agent-catalog'

type TuiAgent = Parameters<typeof toCoreAgentId>[0]
export type { AgentSessionModelOption }
export interface AgentSessionOptionChoice {
  value: string
  label: string
}

export interface CoreAgentModelEntry {
  id: string
  name: string
  unavailable?: string
}

export interface CoreAgentEffortEntry {
  id: string
  name: string
}

export interface CoreAgentListItem {
  id: string
  name: string
  effort_values?: string[]
  models?: CoreAgentModelEntry[]
  model_efforts?: Record<string, CoreAgentEffortEntry[]>
  cached_effort_values?: CoreAgentEffortEntry[]
  chat?: {
    protocol: string
    models?: CoreAgentModelEntry[]
    effort_values?: CoreAgentEffortEntry[]
    model_efforts?: Record<string, CoreAgentEffortEntry[]>
  } | null
}

type RuntimeSettingsApi = Pick<PreloadApi['settings'], 'get' | 'set'>

export interface RuntimeAgentDeps {
  settings?: RuntimeSettingsApi
  detectHostPlatform: () => NodeJS.Platform
  okRpc: (id: string, result: unknown) => RuntimeRpcResponse<unknown>
  isRecord: (value: unknown) => value is Record<string, unknown>
  readNonEmptyString: (obj: Record<string, unknown>, key: string) => string | undefined
}

function extractMutation(
  params: unknown,
  isRecord: RuntimeAgentDeps['isRecord']
): AgentLaunchSettingsMutation | null {
  if (!isRecord(params)) return null
  const candidate = isRecord(params.mutation) ? params.mutation : params
  if (typeof candidate.type !== 'string') return null
  return candidate as AgentLaunchSettingsMutation
}

export async function handleGetAgentLaunch(deps: RuntimeAgentDeps) {
  if (!deps.settings) {
    return {
      id: 'tauri-get-agent-launch',
      ok: false as const,
      error: { code: 'unavailable', message: 'Settings API is unavailable.' }
    }
  }
  const current = await deps.settings.get()
  const settings = projectAgentLaunchSettings(current, deps.detectHostPlatform())
  return deps.okRpc('tauri-get-agent-launch', { settings })
}

export async function handleMutateAgentLaunch(params: unknown, deps: RuntimeAgentDeps) {
  if (!deps.settings) {
    return {
      id: 'tauri-mutate-agent-launch',
      ok: false as const,
      error: { code: 'unavailable', message: 'Settings API is unavailable.' }
    }
  }
  const mutation = extractMutation(params, deps.isRecord)
  if (!mutation) {
    return {
      id: 'tauri-mutate-agent-launch',
      ok: false as const,
      error: { code: 'invalid_params', message: 'Invalid agent launch mutation.' }
    }
  }
  try {
    const platform = deps.detectHostPlatform()
    const current = await deps.settings.get()
    const updates = agentLaunchSettingsMutationUpdates(current, mutation, platform)
    const next = await deps.settings.set(updates)
    return deps.okRpc('tauri-mutate-agent-launch', {
      settings: projectAgentLaunchSettings(next, platform)
    })
  } catch (error) {
    return {
      id: 'tauri-mutate-agent-launch',
      ok: false as const,
      error: {
        code: 'invalid_params',
        message: error instanceof Error ? error.message : 'Failed to update agent settings.'
      }
    }
  }
}

export function mapCoreAgentEfforts(item: CoreAgentListItem): AgentSessionOptionChoice[] {
  const effortValues =
    item.chat?.effort_values && item.chat.effort_values.length > 0
      ? item.chat.effort_values
      : item.cached_effort_values
  if (effortValues && effortValues.length > 0) {
    return effortValues.map((effort) => ({
      value: effort.id,
      label: effort.name || effort.id
    }))
  }
  return (item.effort_values ?? []).map((value) => ({ value, label: value }))
}

export function mapCoreAgentModels(item: CoreAgentListItem): AgentSessionModelOption[] {
  const chatModels = item.chat?.models
  const models = chatModels && chatModels.length > 0 ? chatModels : (item.models ?? [])
  if (models.length === 0) return []
  const globalEfforts = mapCoreAgentEfforts(item)
  const modelEffortsMap = item.chat?.model_efforts ?? item.model_efforts
  const defaultIndex = models.findIndex((model) => !model.unavailable)
  return models.map((model, index) => {
    const perModel = modelEffortsMap?.[model.id]
    const efforts =
      perModel && perModel.length > 0
        ? perModel.map((effort) => ({ value: effort.id, label: effort.name || effort.id }))
        : globalEfforts
    const defaultEffort = efforts.find((e) => e.value === 'medium')?.value ?? efforts[0]?.value
    return {
      id: model.id,
      label: model.name || model.id,
      isDefault: index === defaultIndex,
      ...(defaultEffort ? { defaultEffort } : {}),
      ...(model.unavailable ? { unavailableReason: model.unavailable } : {}),
      efforts
    }
  })
}

export async function readCoreAgentCatalogItem(
  orcaAgentId: string
): Promise<CoreAgentListItem | null> {
  if (!isTauriRuntime()) return null
  const coreId = toCoreAgentId(orcaAgentId as TuiAgent)
  if (!coreId) return null
  const items = await coreCall<CoreAgentListItem[]>('agent.list', {})
  return items.find((entry) => entry.id === coreId) ?? null
}

export async function handleAgentSessionModelCatalog(
  params: unknown,
  deps: RuntimeAgentDeps
): Promise<RuntimeRpcResponse<unknown>> {
  const record = deps.isRecord(params) ? params : {}
  const agentId =
    deps.readNonEmptyString(record, 'agent') ?? deps.readNonEmptyString(record, 'agentId')
  if (!agentId) {
    const empty: AgentSessionModelCatalogResult = { origin: 'unknown' }
    return deps.okRpc('tauri-agent-model-catalog', empty)
  }
  try {
    const item = await readCoreAgentCatalogItem(agentId)
    const models = item ? mapCoreAgentModels(item) : []
    const result: AgentSessionModelCatalogResult =
      models.length > 0
        ? { origin: 'probe', fetchedAt: Date.now(), models }
        : { origin: 'unknown' }
    return deps.okRpc('tauri-agent-model-catalog', result)
  } catch {
    const empty: AgentSessionModelCatalogResult = { origin: 'unknown' }
    return deps.okRpc('tauri-agent-model-catalog', empty)
  }
}

export async function dispatchAgentRuntimeCall(
  method: string,
  params: unknown,
  deps: RuntimeAgentDeps
): Promise<RuntimeRpcResponse<unknown> | null> {
  if (method === 'settings.getAgentLaunch') {
    return handleGetAgentLaunch(deps)
  }
  if (method === 'settings.mutateAgentLaunch') {
    return handleMutateAgentLaunch(params, deps)
  }
  if (method === 'agentSession.modelCatalog') {
    return handleAgentSessionModelCatalog(params, deps)
  }
  return null
}
