import type { PreloadApi } from '../../../preload/api-types'
import { createWebTelemetryApi } from '../web/preload-api/diagnostics/web-telemetry-api'
import { createWebPlatformApi } from '../web/preload-api/host-capabilities/web-platform-api'
import { createWebPluginsApi } from '../web/preload-api/host-capabilities/web-plugins-api'
import { createWebKeybindingsApi } from '../web/preload-api/keybindings/web-keybindings-api'
import { withFallback } from '../web/preload-api/web-fallback-api'
import { createTauriAccountsApi } from './api/accounts-api'
import { createTauriAppCoreApi } from './api/app-api'
import { createTauriIntegrationsApi } from './api/integrations-api'
import { createTauriRateLimitsApi } from './api/rate-limits-api'
import {
  createTauriBrowserMobileApi,
  createTauriRuntimeApi,
  createTauriRuntimeEnvironmentsApi
} from './api/runtime-api'
import { createSafeDefaultSettings, createTauriSettingsStateApi } from './api/settings-api'
import { createTauriWorkspaceApi } from './api/workspace-api'

export { createSafeDefaultSettings }

export function createTauriPreloadApi(): Partial<PreloadApi> {
  const safeSettings = createSafeDefaultSettings()
  const webPlatform = createWebPlatformApi()
  return {
    ...webPlatform,
    platform: {
      get: () => ({
        ...webPlatform.platform!.get(),
        platform: 'win32'
      })
    },
    ...createWebTelemetryApi(),
    keybindings: createWebKeybindingsApi(),
    plugins: createWebPluginsApi() as Partial<PreloadApi['plugins']> as PreloadApi['plugins'],
    ...createTauriAppCoreApi(),
    ...createTauriSettingsStateApi(safeSettings),
    ...createTauriIntegrationsApi(),
    runtime: createTauriRuntimeApi(),
    runtimeEnvironments: createTauriRuntimeEnvironmentsApi(),
    ...createTauriBrowserMobileApi(),
    rateLimits: createTauriRateLimitsApi(),
    ...createTauriWorkspaceApi(),
    ...createTauriAccountsApi()
  }
}

export function installTauriPreloadApi(): void {
  const tauriWindow = window as unknown as { __PANDORA_TAURI__?: boolean }
  tauriWindow.__PANDORA_TAURI__ = true
  window.api = withFallback(createTauriPreloadApi(), []) as PreloadApi
}
