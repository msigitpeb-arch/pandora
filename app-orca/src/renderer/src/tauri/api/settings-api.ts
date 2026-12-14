import type { PreloadApi } from '../../../../preload/api-types'
import type { GlobalSettings } from '../../../../shared/settings/global-settings-types'
import { getDefaultOnboardingState } from '../../../../shared/onboarding/onboarding-defaults'
import {
  getDefaultSettings,
  getDefaultUIState,
  getDefaultWorkspaceSession
} from '../../../../shared/orca-profiles/constants'
import {
  getDefaultCommitMessageAiSettings,
  getDefaultSourceControlAiSettings
} from '../../../../shared/source-control/ai/settings/source-control-ai-settings'
import {
  noopUnsubscribe,
  ONBOARDING_STORAGE_KEY,
  readJson,
  SESSION_STORAGE_KEY,
  SETTINGS_STORAGE_KEY,
  UI_STORAGE_KEY,
  writeJson
} from '../../web/preload-api/web-storage'
import { createTauriUiWindowApi } from './window-api'

export function createSafeDefaultSettings(): GlobalSettings {
  return {
    ...getDefaultSettings('~'),
    theme: 'dark',
    claudeOAuthUsageEnabled: false,
    commitMessageAi: { ...getDefaultCommitMessageAiSettings(), enabled: false },
    sourceControlAi: { ...getDefaultSourceControlAiSettings(), enabled: false },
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

export function createTauriSettingsStateApi(
  safeSettings: GlobalSettings
): Pick<PreloadApi, 'settings' | 'ui' | 'onboarding' | 'session'> {
  return {
    settings: {
      get: async () => ({ ...readJson(SETTINGS_STORAGE_KEY, safeSettings), ...safeSettings }),
      getSync: () => ({ ...readJson(SETTINGS_STORAGE_KEY, safeSettings), ...safeSettings }),
      set: async (updates) => {
        const next = { ...readJson(SETTINGS_STORAGE_KEY, safeSettings), ...updates, ...safeSettings }
        writeJson(SETTINGS_STORAGE_KEY, next)
        return next
      },
      listFonts: () => Promise.resolve([]),
      onChanged: () => noopUnsubscribe
    } as Partial<PreloadApi['settings']> as PreloadApi['settings'],
    ui: {
      ...createTauriUiWindowApi(),
      get: async () => readJson(UI_STORAGE_KEY, getDefaultUIState()),
      set: async (updates) => {
        writeJson(UI_STORAGE_KEY, { ...readJson(UI_STORAGE_KEY, getDefaultUIState()), ...updates })
      },
      getZoomLevel: () => 0,
      setZoomLevel: async () => undefined,
      onCommand: () => noopUnsubscribe
    } as Partial<PreloadApi['ui']> as PreloadApi['ui'],
    onboarding: {
      get: async () => readJson(ONBOARDING_STORAGE_KEY, getDefaultOnboardingState()),
      getChatUiLaunchTipVariant: async () => 'none' as const
    } as Partial<PreloadApi['onboarding']> as PreloadApi['onboarding'],
    session: {
      get: async () => readJson(SESSION_STORAGE_KEY, getDefaultWorkspaceSession())
    } as Partial<PreloadApi['session']> as PreloadApi['session']
  }
}
