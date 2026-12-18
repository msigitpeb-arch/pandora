import type { PreloadApi } from '../../../../preload/api-types'
import { noopUnsubscribe } from '../../web/preload-api/web-storage'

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
