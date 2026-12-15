import type { PreloadApi } from '../../../../preload/api-types'
import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import { isTuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent-config'
import type { StartupCommandDelivery } from '../../../../shared/agent-launch/startup/codex-startup-delivery'
import { agentKindToTuiAgent } from '../../../../shared/agent-status/identity/agent-kind'
import type { RuntimeRpcResponse } from '../../../../shared/remote-runtime/rpc/runtime-rpc-envelope'
import type { RuntimeStatus } from '../../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import { AGENT_KIND_VALUES } from '../../../../shared/telemetry/schemas/telemetry-property-schemas'
import { noopUnsubscribe } from '../../web/preload-api/web-storage'
import {
  clearPaneWindowTabState,
  registerPendingWindowTabStart
} from './pty-window-tab-registry'

function detectHostPlatform(): NodeJS.Platform {
  if (typeof navigator === 'undefined') return 'win32'
  const raw = `${navigator.platform} ${navigator.userAgent}`.toLowerCase()
  if (raw.includes('mac') || raw.includes('darwin')) return 'darwin'
  if (raw.includes('linux')) return 'linux'
  return 'win32'
}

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
  const rawWorktree = readNonEmptyString(params, 'worktree') ?? ''
  const worktreeId = rawWorktree.startsWith('id:') ? rawWorktree.slice(3) : rawWorktree
  const paneKey = `${tabId}:${leafId}`
  const env = readStringRecord(params.env)
  const envToDelete = readStringArray(params.envToDelete)
  const launchAgent = readPendingLaunchAgent(params)
  const startupCommandDelivery = readStartupCommandDelivery(params.startupCommandDelivery)
  registerPendingWindowTabStart(paneKey, {
    cwd: readNonEmptyString(params, 'cwd'),
    shell: readNonEmptyString(params, 'shell'),
    command: readNonEmptyString(params, 'command'),
    startupPrompt: readNonEmptyString(params, 'startupPrompt'),
    ...(env ? { env } : {}),
    ...(envToDelete ? { envToDelete } : {}),
    ...(launchAgent ? { launchAgent } : {}),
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

function handleRuntimeCall(args: { method: string; params?: unknown }): RuntimeRpcResponse<unknown> {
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
  return {
    id: 'tauri-unavailable',
    ok: false,
    error: { code: 'unavailable', message: 'Runtime is unavailable in Tauri.' }
  }
}

export function createTauriRuntimeApi(): PreloadApi['runtime'] {
  return {
    syncAgentStatus: async () => ({ accepted: false, reason: 'superseded' }),
    syncWindowGraph: async () => createUnavailableRuntimeStatus(),
    getStatus: async () => createUnavailableRuntimeStatus(),
    call: async (args) => handleRuntimeCall(args),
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
    onOrchestrationSessionWorkersChanged: () => noopUnsubscribe
  } as Partial<PreloadApi['runtime']> as PreloadApi['runtime']
}

export function createTauriRuntimeEnvironmentsApi(): PreloadApi['runtimeEnvironments'] {
  return {
    list: async () => [],
    getStatusSnapshots: async () => [],
    onStatusChanged: () => noopUnsubscribe,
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

export function createTauriBrowserMobileApi(): Pick<
  PreloadApi,
  'browser' | 'browserPasswords' | 'mobile'
> {
  return {
    browser: {
      listPasskeyRequests: () => Promise.resolve([]),
      listSignInImportOffers: () => Promise.resolve([]),
      sessionListProfiles: () => Promise.resolve([]),
      onSessionProfilesChanged: () => noopUnsubscribe,
      identityGet: () => Promise.resolve(null),
      sessionDetectBrowsers: () => Promise.resolve([]),
      sitePermissionsList: () => Promise.resolve([]),
      extensionsList: () => Promise.resolve({ ok: true as const, active: false, extensions: [] }),
      onExtensionsChanged: () => noopUnsubscribe,
      onGuestLoadFailed: () => noopUnsubscribe,
      onCertificateFailureChanged: () => noopUnsubscribe,
      onNavigationUpdate: () => noopUnsubscribe
    } as Partial<PreloadApi['browser']> as PreloadApi['browser'],
    browserPasswords: {
      getStatus: async () => ({
        availability: { available: false, reason: 'Unavailable in Pandora.' },
        reauthMethod: 'none'
      }),
      list: async () => [],
      listNever: async () => [],
      onSavePrompt: () => noopUnsubscribe,
      onSavePromptClosed: () => noopUnsubscribe,
      onFieldFocus: () => noopUnsubscribe,
      onFieldBlur: () => noopUnsubscribe
    } as Partial<PreloadApi['browserPasswords']> as PreloadApi['browserPasswords'],
    mobile: {
      listNetworkInterfaces: () => Promise.resolve({ interfaces: [] }),
      listDevices: () => Promise.resolve({ devices: [] }),
      listRuntimeAccessGrants: () => Promise.resolve({ grants: [] }),
      getRelayStatus: () => Promise.resolve({ status: 'offline' as const }),
      onRelayStatusChanged: () => noopUnsubscribe,
      onDevicesChanged: () => noopUnsubscribe
    } as Partial<PreloadApi['mobile']> as PreloadApi['mobile']
  }
}
