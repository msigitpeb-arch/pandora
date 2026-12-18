import type { PreloadApi } from '../../../../preload/api-types'
import { noopUnsubscribe } from '../../web/preload-api/web-storage'

export function createTauriPermissionsStubApi(): Pick<
  PreloadApi,
  'computerUsePermissions' | 'developerPermissions' | 'notifications'
> {
  return {
    computerUsePermissions: {
      getStatus: async () => ({
        platform: 'win32',
        helperAppPath: null,
        helperUnavailableReason: 'Computer Use is unavailable in Pandora.',
        permissions: [
          { id: 'accessibility', status: 'unsupported' },
          { id: 'screenshots', status: 'unsupported' }
        ]
      }),
      openSetup: async () => ({
        platform: 'win32',
        helperAppPath: null,
        openedSettings: false,
        launchedHelper: false
      }),
      reset: async () => ({
        platform: 'win32',
        helperAppPath: null,
        helperUnavailableReason: 'Computer Use is unavailable in Pandora.',
        permissions: [
          { id: 'accessibility', status: 'unsupported' },
          { id: 'screenshots', status: 'unsupported' }
        ],
        bundleId: null
      })
    },
    developerPermissions: {
      getStatus: async () => [],
      request: async ({ id }) => ({
        id,
        status: 'unsupported' as const,
        openedSystemSettings: false
      }),
      openSettings: async () => undefined,
      testLocalNetworkConnection: async ({ host, port }) => ({
        ok: false,
        host,
        port,
        testedAt: 0,
        error: 'unsupported'
      })
    } as Partial<PreloadApi['developerPermissions']> as PreloadApi['developerPermissions'],
    notifications: {
      getDesktopAwayState: async () => false,
      openSystemSettings: async () => undefined,
      getPermissionStatus: async () => ({
        platform: 'win32' as const,
        supported: false,
        requested: false
      }),
      probeDelivery: async () => ({ state: 'unsupported' as const, authoritative: true }),
      playSound: async () => ({ played: false }),
      onPlayRequested: () => noopUnsubscribe
    } as Partial<PreloadApi['notifications']> as PreloadApi['notifications']
  }
}
