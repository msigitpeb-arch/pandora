import type { PreloadApi } from '../../../../preload/api-types'
import type { RuntimeStatus } from '../../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import { noopUnsubscribe } from '../../web/preload-api/web-storage'

function createUnavailableRuntimeStatus(): RuntimeStatus {
  return {
    runtimeId: 'tauri-local',
    rendererGraphEpoch: 0,
    graphStatus: 'unavailable',
    authoritativeWindowId: null,
    liveTabCount: 0,
    liveLeafCount: 0
  }
}

export function createTauriRuntimeApi(): PreloadApi['runtime'] {
  return {
    syncAgentStatus: async () => ({ accepted: false, reason: 'superseded' }),
    syncWindowGraph: async () => createUnavailableRuntimeStatus(),
    getStatus: async () => createUnavailableRuntimeStatus(),
    call: async (args) => {
      if (args.method === 'bots.list') {
        return { id: 'tauri-bots-list', ok: true, result: { bots: [] } }
      }
      if (args.method === 'bots.groups.list') {
        return { id: 'tauri-bots-groups-list', ok: true, result: { groups: [] } }
      }
      return {
        id: 'tauri-unavailable',
        ok: false,
        error: { code: 'unavailable', message: 'Runtime is unavailable in Tauri.' }
      }
    },
    subscribe: async () => ({ unsubscribe: noopUnsubscribe, sendBinary: () => {} }),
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

export function createTauriBrowserMobileApi(): Pick<PreloadApi, 'browser' | 'mobile'> {
  return {
    browser: {
      listPasskeyRequests: () => Promise.resolve([]),
      listSignInImportOffers: () => Promise.resolve([])
    } as Partial<PreloadApi['browser']> as PreloadApi['browser'],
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
