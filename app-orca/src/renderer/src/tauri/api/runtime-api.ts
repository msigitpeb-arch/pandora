import type { PreloadApi } from '../../../../preload/api-types'
import { detectHostPlatform } from '../host-platform'
import {
  dispatchAgentRuntimeCall,
  type RuntimeAgentDeps
} from './runtime-agent-launch-settings'
import type { AgentPaneLaunchRequest } from '../../../../shared/agent-launch/contracts/agent-pane-launch-request'
import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import { isTuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent-config'
import type { StartupCommandDelivery } from '../../../../shared/agent-launch/startup/codex-startup-delivery'
import { agentKindToTuiAgent } from '../../../../shared/agent-status/identity/agent-kind'
import type { RuntimeRpcResponse } from '../../../../shared/remote-runtime/rpc/runtime-rpc-envelope'
import {
  UNPUBLISHED_WORKTREE_PUBLICATION_EPOCH,
  type RuntimeMobileSessionTabsResult,
  type RuntimeStatus
} from '../../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import { AGENT_KIND_VALUES } from '../../../../shared/telemetry/schemas/telemetry-property-schemas'
import { noopUnsubscribe } from '../../web/preload-api/web-storage'
import {
  clearPaneWindowTabState,
  registerPendingWindowTabStart
} from './pty-window-tab-registry'

function createUnavailableRuntimeStatus(): RuntimeStatus {
  return {
    runtimeId: 'tauri-local',
    rendererGraphEpoch: 0,
    graphStatus: 'unavailable',
    authoritativeWindowId: null,
    liveTabCount: 0,
    liveLeafCount: 0,
    hostPlatform: detectHostPlatform()
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readNonEmptyString(obj: Record<string, unknown>, key: string): string | undefined {
  const val = obj[key]
  return typeof val === 'string' && val.length > 0 ? val : undefined
}

function readStringRecord(value: unknown): Record<string, string> | undefined {
  if (!isRecord(value)) return undefined
  const entries = Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === 'string')
  return entries.length > 0 ? Object.fromEntries(entries) : undefined
}

function readStringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined
  const items = value.filter((item): item is string => typeof item === 'string')
  return items.length > 0 ? items : undefined
}

function readPendingLaunchAgent(params: Record<string, unknown>): TuiAgent | undefined {
  if (isTuiAgent(params.launchAgent)) return params.launchAgent
  if (
    isRecord(params.agentLaunch) &&
    isRecord(params.agentLaunch.launch) &&
    isTuiAgent(params.agentLaunch.launch.agent)
  ) {
    return params.agentLaunch.launch.agent
  }
  const telemetry = params.telemetry
  if (isRecord(telemetry) && typeof telemetry.agent_kind === 'string') {
    const agentKind = telemetry.agent_kind
    const matched = AGENT_KIND_VALUES.find((candidate) => candidate === agentKind)
    const tuiAgent = agentKindToTuiAgent(matched)
    if (tuiAgent) return tuiAgent
  }
  return undefined
}

function readStartupCommandDelivery(value: unknown): StartupCommandDelivery | undefined {
  return value === 'fast' || value === 'shell-ready' ? value : undefined
}

const TAURI_META = { runtimeId: 'tauri-local' }

function okRpc(id: string, result: unknown): RuntimeRpcResponse<unknown> {
  return { id, ok: true, result, _meta: TAURI_META }
}

function readWorktreeId(params: Record<string, unknown>): string {
  const raw = readNonEmptyString(params, 'worktree') ?? ''
  return raw.startsWith('id:') ? raw.slice(3) : raw
}

function handleSessionTabsList(params: unknown): RuntimeRpcResponse<unknown> {
  const worktree = isRecord(params) ? readWorktreeId(params) : ''
  const snapshot: RuntimeMobileSessionTabsResult = {
    worktree,
    publicationEpoch: UNPUBLISHED_WORKTREE_PUBLICATION_EPOCH,
    snapshotVersion: 0,
    activeGroupId: null,
    activeTabId: null,
    activeTabType: null,
    tabs: []
  }
  return okRpc('tauri-session-tabs-list', snapshot)
}

function handleTerminalCreate(params: unknown): RuntimeRpcResponse<unknown> {
  if (!isRecord(params)) {
    return {
      id: 'tauri-terminal-create-invalid',
      ok: false,
      error: { code: 'invalid_params', message: 'Expected terminal.create params object.' }
    }
  }
  const tabId = readNonEmptyString(params, 'tabId') ?? 'tab'
  const leafId = readNonEmptyString(params, 'leafId') ?? 'leaf'
  const worktreeId = readWorktreeId(params)
  const paneKey = `${tabId}:${leafId}`
  const env = readStringRecord(params.env)
  const envToDelete = readStringArray(params.envToDelete)
  const launchAgent = readPendingLaunchAgent(params)
  const agentLaunch =
    isRecord(params.agentLaunch) && isRecord(params.agentLaunch.launch)
      ? (params.agentLaunch as AgentPaneLaunchRequest)
      : undefined
  const startupCommandDelivery = readStartupCommandDelivery(params.startupCommandDelivery)
  registerPendingWindowTabStart(paneKey, {
    cwd: readNonEmptyString(params, 'cwd'),
    shell: readNonEmptyString(params, 'shell'),
    command: readNonEmptyString(params, 'command'),
    startupPrompt: readNonEmptyString(params, 'startupPrompt'),
    ...(env ? { env } : {}),
    ...(envToDelete ? { envToDelete } : {}),
    ...(launchAgent ? { launchAgent } : {}),
    ...(agentLaunch ? { agentLaunch } : {}),
    ...(startupCommandDelivery ? { startupCommandDelivery } : {})
  })
  return okRpc('tauri-terminal-create', {
    terminal: {
      handle: paneKey,
      worktreeId,
      tabId,
      paneKey,
      title: null
    }
  })
}

function handleLayoutApply(params: unknown): RuntimeRpcResponse<unknown> {
  const command = isRecord(params) && isRecord(params.command) ? params.command : null
  const cmdType = command ? readNonEmptyString(command, 'type') : undefined
  if (cmdType === 'createTerminalTab') {
    if (command && command.initial !== undefined) {
      return okRpc('tauri-layout-apply', { ok: false, code: 'host_not_owned' })
    }
    return okRpc('tauri-layout-apply', { ok: true, result: {} })
  }
  if (cmdType === 'startPane') {
    return okRpc('tauri-layout-apply', { ok: true, result: {} })
  }
  if (cmdType === 'restartPane' && command) {
    const paneKey = readNonEmptyString(command, 'paneKey')
    const tabId = readNonEmptyString(command, 'tabId')
    if (paneKey) {
      clearPaneWindowTabState(paneKey)
    }
    return okRpc('tauri-layout-apply', {
      ok: true,
      result: { ...(tabId ? { tabId } : {}), ...(paneKey ? { paneKey } : {}) }
    })
  }
  return {
    id: 'tauri-layout-apply-unsupported',
    ok: false,
    error: {
      code: 'method_not_found',
      message: 'Layout commands are handled locally in Pandora.'
    }
  }
}

async function handleRuntimeCall(
  args: { method: string; params?: unknown },
  deps: RuntimeAgentDeps
): Promise<RuntimeRpcResponse<unknown>> {
  if (args.method === 'session.tabs.list') {
    return handleSessionTabsList(args.params)
  }
  if (args.method === 'session.tabs.listAll') {
    return okRpc('tauri-session-tabs-list-all', { snapshots: [], authoritative: true })
  }
  if (args.method === 'bots.list') {
    return okRpc('tauri-bots-list', { bots: [] })
  }
  if (args.method === 'bots.groups.list') {
    return okRpc('tauri-bots-groups-list', { groups: [] })
  }
  if (args.method === 'terminal.create') {
    return handleTerminalCreate(args.params)
  }
  if (args.method === 'layout.apply') {
    return handleLayoutApply(args.params)
  }
  const agentResult = await dispatchAgentRuntimeCall(args.method, args.params, deps)
  if (agentResult) {
    return agentResult
  }
  return {
    id: 'tauri-unavailable',
    ok: false,
    error: { code: 'unavailable', message: 'Runtime is unavailable in Tauri.' }
  }
}

export interface CreateTauriRuntimeApiOptions {
  settings?: Pick<PreloadApi['settings'], 'get' | 'set'>
}

export function createTauriRuntimeApi(
  options: CreateTauriRuntimeApiOptions = {}
): PreloadApi['runtime'] {
  const deps: RuntimeAgentDeps = {
    settings: options.settings,
    detectHostPlatform,
    okRpc,
    isRecord,
    readNonEmptyString
  }
  return {
    syncAgentStatus: async () => ({ accepted: false, reason: 'superseded' }),
    syncWindowGraph: async () => createUnavailableRuntimeStatus(),
    getStatus: async () => createUnavailableRuntimeStatus(),
    call: async (args) => handleRuntimeCall(args, deps),
    subscribe: async (args, callback) => {
      if (args.method === 'layout.subscribe') {
        queueMicrotask(() => {
          callback({
            id: 'tauri-layout-subscribe',
            ok: false,
            error: {
              code: 'method_not_found',
              message: 'Layout stream is unavailable in Tauri.'
            }
          })
        })
      }
      return { unsubscribe: noopUnsubscribe, sendBinary: () => {} }
    },
    getTerminalFitOverrides: () => Promise.resolve([]),
    getTerminalDrivers: () => Promise.resolve([]),
    getBrowserDrivers: () => Promise.resolve([]),
    getBrowserRemoteViewerPages: () => Promise.resolve([]),
    getClientHostedBrowserRows: () => Promise.resolve([]),
    restoreTerminalFit: () => Promise.resolve({ restored: false }),
    reclaimBrowserForDesktop: () => Promise.resolve({ reclaimed: false }),
    onTerminalFitOverrideChanged: () => noopUnsubscribe,
    onTerminalDriverChanged: () => noopUnsubscribe,
    onNativeChatLaunchDraftResolved: () => noopUnsubscribe,
    onBrowserDriverChanged: () => noopUnsubscribe,
    onBrowserRemoteViewersChanged: () => noopUnsubscribe,
    onClientHostedBrowserRowsChanged: () => noopUnsubscribe,
    onSidebarInputsChanged: () => noopUnsubscribe,
    onOrchestrationSessionWorkersChanged: () => noopUnsubscribe,
    onPeerMailReturned: () => noopUnsubscribe,
    onMcpServersChanged: () => noopUnsubscribe
  } as Partial<PreloadApi['runtime']> as PreloadApi['runtime']
}

export function createTauriRuntimeEnvironmentsApi(): PreloadApi['runtimeEnvironments'] {
  return {
    list: async () => [],
    listRelayedWslHosts: async () => [],
    getStatusSnapshots: async () => [],
    onStatusChanged: () => noopUnsubscribe,
    onCatalogChanged: () => noopUnsubscribe,
    onRelayedWslHostListStale: () => noopUnsubscribe,
    onSharedControlDiagnostics: () => noopUnsubscribe,
    onWslAccountNotApplied: () => noopUnsubscribe,
    onBrowserClientHostViewerChanged: () => noopUnsubscribe,
    managedOrcad: {
      listPendingMigrations: async () => []
    } as Partial<NonNullable<PreloadApi['runtimeEnvironments']['managedOrcad']>> as NonNullable<
      PreloadApi['runtimeEnvironments']['managedOrcad']
    >,
    portForwards: {
      list: async () => [],
      add: async () => {
        throw new Error('Port forwarding is unavailable in Tauri.')
      },
      update: async () => {
        throw new Error('Port forwarding is unavailable in Tauri.')
      },
      remove: async () => false,
      ensure: async () => {
        throw new Error('Port forwarding is unavailable in Tauri.')
      },
      wslHostSharesLoopback: async () => false,
      endSession: async () => undefined,
      takeRestoredMoves: async () => [],
      onChanged: () => noopUnsubscribe
    },
    wslHosts: undefined
  } as Partial<PreloadApi['runtimeEnvironments']> as PreloadApi['runtimeEnvironments']
}

export { createTauriBrowserMobileApi } from './browser-mobile-stub'
