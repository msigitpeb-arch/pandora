import type { PreloadApi } from '../../../preload/api-types'
import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import { getDefaultOnboardingState } from '../../../shared/onboarding/onboarding-defaults'
import {
  getDefaultSettings,
  getDefaultUIState,
  getDefaultWorkspaceSession
} from '../../../shared/orca-profiles/constants'
import {
  getDefaultCommitMessageAiSettings,
  getDefaultSourceControlAiSettings
} from '../../../shared/source-control/ai/settings/source-control-ai-settings'
import { MAIN_WINDOW_KEY } from '../../../shared/window-ownership/window-claims'
import { createWebTelemetryApi } from '../web/preload-api/diagnostics/web-telemetry-api'
import { createWebPlatformApi } from '../web/preload-api/host-capabilities/web-platform-api'
import { createWebPluginsApi } from '../web/preload-api/host-capabilities/web-plugins-api'
import { createWebKeybindingsApi } from '../web/preload-api/keybindings/web-keybindings-api'
import { withFallback } from '../web/preload-api/web-fallback-api'
import { noopUnsubscribe } from '../web/preload-api/web-storage'
import { createTauriIntegrationsApi } from './api/integrations-api'
import {
  createTauriBrowserMobileApi,
  createTauriRuntimeApi,
  createTauriRuntimeEnvironmentsApi
} from './api/runtime-api'

export function createSafeDefaultSettings(): GlobalSettings {
  return {
    ...getDefaultSettings('~'),
    claudeOAuthUsageEnabled: false,
    commitMessageAi: {
      ...getDefaultCommitMessageAiSettings(),
      enabled: false
    },
    sourceControlAi: {
      ...getDefaultSourceControlAiSettings(),
      enabled: false
    },
    botsEnabled: false,
    pluginSystemEnabled: false,
    browserExtensionsEnabled: false,
    agentBrowserUseEnabled: false,
    artifactSharingEnabled: false,
    antigravityServerAutoUpdateEnabled: false,
    floatingTerminalEnabled: false,
    experimentalMobile: false,
    mobileEmulatorEnabled: false,
    codexManagedAccounts: [],
    activeCodexManagedAccountId: null,
    activeCodexManagedAccountIdsByRuntime: { host: null, wsl: {} },
    claudeManagedAccounts: [],
    activeClaudeManagedAccountId: null,
    providerAccountOrder: {}
  }
}

function createOwnershipStub(): PreloadApi['ownership'] {
  return {
    windowKey: MAIN_WINDOW_KEY,
    windowKind: 'main',
    get: () => Promise.resolve({ claims: [], ownerByWorkspace: {} }),
    onChanged: () => noopUnsubscribe,
    onMoved: () => noopUnsubscribe,
    onMoveFailed: () => noopUnsubscribe,
    onCreatedElsewhere: () => noopUnsubscribe,
    select: () => Promise.resolve({ ok: false }),
    launchAgent: () => Promise.resolve({ ok: false, code: 'owner_unavailable' }),
    onLaunchAgent: () => noopUnsubscribe,
    replyLaunchAgentResult: () => {},
    onRelease: () => noopUnsubscribe,
    onReleaseAborted: () => noopUnsubscribe,
    replyReleased: () => {}
  }
}

export function createTauriPreloadApi(): Partial<PreloadApi> {
  const safeSettings = createSafeDefaultSettings()
  return {
    ...createWebPlatformApi(),
    ...createWebTelemetryApi(),
    app: {
      getVersion: () => Promise.resolve('0.1.0'),
      isPackaged: () => Promise.resolve(false),
      isInstalledBundleReplaced: () => Promise.resolve(false),
      getIdentity: () =>
        Promise.resolve({
          name: 'Pandora',
          isDev: false,
          devLabel: null,
          devBranch: null,
          devWorktreeName: null,
          devRepoRoot: null,
          dockBadgeLabel: null
        }),
      getLocalHostname: () => Promise.resolve(''),
      isProfileStateSaveDelayed: () => Promise.resolve(false),
      onProfileStateSaveDelayChanged: () => noopUnsubscribe,
      onRestartRequested: () => noopUnsubscribe,
      holdsStructuredAgentSessions: () => Promise.resolve(false),
      onStructuredAgentSessionsHeldChanged: () => noopUnsubscribe,
      getMacCapturedDigitRowChords: () => Promise.resolve([]),
      getKeyboardLayoutSnapshot: () => Promise.resolve(null),
      onKeyboardLayoutChanged: () => noopUnsubscribe
    } as Partial<PreloadApi['app']> as PreloadApi['app'],
    keybindings: createWebKeybindingsApi(),
    plugins: createWebPluginsApi() as Partial<PreloadApi['plugins']> as PreloadApi['plugins'],
    ...createTauriIntegrationsApi(),
    runtime: createTauriRuntimeApi(),
    runtimeEnvironments: createTauriRuntimeEnvironmentsApi(),
    ...createTauriBrowserMobileApi(),
    orcaProfiles: {
      initialManagedDevice: false
    } as Partial<PreloadApi['orcaProfiles']> as PreloadApi['orcaProfiles'],
    settings: {
      get: async () => safeSettings,
      getSync: () => safeSettings,
      set: async (updates) => ({ ...safeSettings, ...updates }),
      listFonts: () => Promise.resolve([]),
      onChanged: () => noopUnsubscribe
    } as Partial<PreloadApi['settings']> as PreloadApi['settings'],
    ui: {
      get: async () => getDefaultUIState(),
      set: async () => undefined,
      getZoomLevel: () => 0,
      setZoomLevel: async () => undefined,
      onCommand: () => noopUnsubscribe
    } as Partial<PreloadApi['ui']> as PreloadApi['ui'],
    onboarding: {
      get: async () => getDefaultOnboardingState()
    } as Partial<PreloadApi['onboarding']> as PreloadApi['onboarding'],
    session: {
      get: async () => getDefaultWorkspaceSession()
    } as Partial<PreloadApi['session']> as PreloadApi['session'],
    repos: {
      list: async () => []
    } as Partial<PreloadApi['repos']> as PreloadApi['repos'],
    projects: {
      list: async () => []
    } as Partial<PreloadApi['projects']> as PreloadApi['projects'],
    projectGroups: {
      list: async () => []
    } as Partial<PreloadApi['projectGroups']> as PreloadApi['projectGroups'],
    worktrees: {
      list: async () => []
    } as Partial<PreloadApi['worktrees']> as PreloadApi['worktrees'],
    ownership: createOwnershipStub(),
    memory: {
      getSnapshot: () => Promise.resolve(null),
      readPerfNoticeSignals: () => Promise.resolve(null),
      countHiddenBrowserPages: () => Promise.resolve(0),
      resourceWindowVisible: () => Promise.resolve(true),
      onResourceWindowVisibility: () => noopUnsubscribe
    } as Partial<PreloadApi['memory']> as PreloadApi['memory'],
    agentAwake: {
      getStatus: async () => ({ mode: 'off' as const, active: false }),
      onChanged: () => noopUnsubscribe
    },
    stats: {
      getSummary: async () => ({
        totalAgentsSpawned: 0,
        totalPRsCreated: 0,
        totalAgentTimeMs: 0,
        firstEventAt: null
      })
    }
  }
}

export function installTauriPreloadApi(): void {
  const tauriWindow = window as unknown as { __PANDORA_TAURI__?: boolean }
  tauriWindow.__PANDORA_TAURI__ = true
  window.api = withFallback(createTauriPreloadApi(), []) as PreloadApi
}
