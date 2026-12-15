import type { PreloadApi } from '../../../preload/api-types'
import { createWebTelemetryApi } from '../web/preload-api/diagnostics/web-telemetry-api'
import { createWebPlatformApi } from '../web/preload-api/host-capabilities/web-platform-api'
import { createWebPluginsApi } from '../web/preload-api/host-capabilities/web-plugins-api'
import { withFallback } from '../web/preload-api/web-fallback-api'
import { createTauriAccountsApi } from './api/accounts-api'
import { createTauriAgentStatusApi } from './api/agent-status-api'
import { createTauriAppCoreApi } from './api/app-api'
import { createTauriFsApi } from './api/fs-api'
import { createTauriGitApi } from './api/git-api'
import { createTauriHostedIntegrationsApi } from './api/hosted-integrations-api'
import { createTauriIntegrationsApi } from './api/integrations-api'
import { createTauriKeybindingsApi } from './api/keybindings-api'
import { createTauriPermissionsStubApi } from './api/permissions-stub-api'
import { createTauriPtyApi } from './api/pty-api'
import { createTauriRateLimitsApi } from './api/rate-limits-api'
import {
  createTauriBrowserMobileApi,
  createTauriRuntimeApi,
  createTauriRuntimeEnvironmentsApi
} from './api/runtime-api'
import { createSafeDefaultSettings, createTauriSettingsStateApi } from './api/settings-api'
import { createTauriShellApi } from './api/shell-api'
import { createTauriSpeechApi } from './api/speech-api'
import { createTauriUpdaterApi } from './api/updater-api'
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
    keybindings: createTauriKeybindingsApi(),
    shell: createTauriShellApi() as Partial<PreloadApi['shell']> as PreloadApi['shell'],
    plugins: createWebPluginsApi() as Partial<PreloadApi['plugins']> as PreloadApi['plugins'],
    ...createTauriAppCoreApi(),
    ...createTauriSettingsStateApi(safeSettings),
    ...createTauriIntegrationsApi(),
    ...createTauriHostedIntegrationsApi(),
    runtime: createTauriRuntimeApi(),
    runtimeEnvironments: createTauriRuntimeEnvironmentsApi(),
    ...createTauriBrowserMobileApi(),
    rateLimits: createTauriRateLimitsApi(),
    updater: createTauriUpdaterApi(),
    speech: createTauriSpeechApi(),
    fs: createTauriFsApi(),
    git: createTauriGitApi(),
    ...createTauriPermissionsStubApi(),
    pty: createTauriPtyApi() as Partial<PreloadApi['pty']> as PreloadApi['pty'],
    ...createTauriWorkspaceApi(),
    ...createTauriAccountsApi(),
    agentStatus: createTauriAgentStatusApi()
  }
}

declare global {
  interface Window {
    __PANDORA_TAURI__?: boolean
  }
}

export function installTauriPreloadApi(): void {
  window.__PANDORA_TAURI__ = true
  window.api = withFallback(createTauriPreloadApi(), []) as PreloadApi
}
