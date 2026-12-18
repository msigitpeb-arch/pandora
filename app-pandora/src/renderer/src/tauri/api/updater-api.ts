import type { PreloadApi } from '../../../../preload/api-types'
import { noopUnsubscribe } from '../../web/preload-api/web-storage'

export function createTauriUpdaterApi(): PreloadApi['updater'] {
  return {
    getVersion: async () => '0.1.0',
    getStatus: async () => ({ state: 'idle' as const }),
    check: async () => undefined,
    download: async () => undefined,
    quitAndInstall: async () => ({
      accepted: false as const,
      reason: 'unsupported-install' as const
    }),
    getInstallReadiness: async () => ({
      ok: false as const,
      reason: 'unsupported-install' as const
    }),
    dismissNudge: async () => undefined,
    dismissAvailableUpdate: async () => undefined,
    snoozeRequiredUpdate: async () => undefined,
    getLinuxPackageInstallInstructions: async () => ({
      ok: false as const,
      reason: 'no-package-manager' as const,
      message: 'Auto-update is disabled in Pandora.'
    }),
    showLinuxPackage: async () => undefined,
    listBuilds: async (channel) => ({ ok: true as const, channel, builds: [] }),
    onStatus: () => noopUnsubscribe,
    onClearDismissal: () => noopUnsubscribe
  }
}
