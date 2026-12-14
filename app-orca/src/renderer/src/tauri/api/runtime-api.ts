import type { PreloadApi } from '../../../../preload/api-types'
import { noopUnsubscribe } from '../../web/preload-api/web-storage'

export function createTauriRuntimeApi(): PreloadApi['runtime'] {
  return {
    syncAgentStatus: async () => ({ accepted: false, reason: 'superseded' }),
    syncWindowGraph: async () => ({ connected: false }) as never,
    getStatus: async () => ({ connected: false }) as never,
    call: async () => ({
      id: 'tauri-unavailable',
      ok: false,
      error: { code: 'unavailable', message: 'Runtime is unavailable in Tauri.' }
    }),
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
    wslHosts: undefined
  } as unknown as PreloadApi['runtimeEnvironments']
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
