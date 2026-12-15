import type { PreloadApi } from '../../../../preload/api-types'
import { FEATURE_TIP_SEEN_IDS } from '../../../../shared/feature-education/feature-tips'
import type { PersistedUIState } from '../../../../shared/orca-profiles/persisted-ui-state-types'
import type { GlobalSettings } from '../../../../shared/settings/global-settings-types'
import { syncCoreAgentSettings } from './tauri-agent-core-sync'
import { getDefaultOnboardingState } from '../../../../shared/onboarding/onboarding-defaults'
import {
  getDefaultSettings,
  getDefaultUIState,
  getDefaultWorkspaceSession
} from '../../../../shared/orca-profiles/constants'
import { applyWorkspaceSessionEntriesPatch } from '../../../../shared/workspace-session/workspace-session-entries-patch'
import type { WorkspaceSessionState } from '../../../../shared/workspace-session/workspace-session-state-types'
import {
  getDefaultCommitMessageAiSettings,
  getDefaultSourceControlAiSettings
} from '../../../../shared/source-control/ai/settings/source-control-ai-settings'
import { createEmptyWebKeybindingDocument } from '../../web/preload-api/keybindings/web-keybindings-api'
import {
  KEYBINDINGS_STORAGE_KEY,
  noopUnsubscribe,
  ONBOARDING_STORAGE_KEY,
  SESSION_STORAGE_KEY,
  SETTINGS_STORAGE_KEY,
  UI_STORAGE_KEY
} from '../../web/preload-api/web-storage'
import { isTauriRuntime } from '../core/core-client'
import {
  CORE_KV_KEYS,
  hydrateCoreKv,
  readCoreKv,
  readCoreKvSync,
  writeCoreKv
} from '../core/core-kv-store'
import { createTauriUiWindowApi } from './window-api'
import { createTauriUiEventsStub } from './ui-events-stub'

export const FORCED_SAFE_SETTINGS: Partial<GlobalSettings> = {
  claudeOAuthUsageEnabled: false,
  geminiCliOAuthEnabled: false,
  autoRenameBranchFromWork: false,
  tabAutoGenerateTitle: false,
  editorRemoteJsonSchemas: false,
  telemetry: {
    optedIn: false,
    installId: '00000000-0000-4000-8000-000000000000',
    existedBeforeTelemetryRelease: true
  },
  agentPermissionDefault: 'ask',
  agentWorkspaceTrustEnabled: false,
  agentStatusHooksEnabled: false,
  nativeChatResumeWorkOnRestart: false,
  nativeChatAutoContinueAfterUsageLimit: false,
  nativeChatLinkPreviews: false,
  nativeChatPermissionMode: 'ask',
  agentStateRulesLiveUpdates: false,
  codexShareHistoryAcrossAccounts: false,
  commitMessageAi: { ...getDefaultCommitMessageAiSettings(), enabled: false },
  sourceControlAi: { ...getDefaultSourceControlAiSettings(), enabled: false },
  botsEnabled: false,
  pluginSystemEnabled: false,
  browserExtensionsEnabled: false,
  agentBrowserUseEnabled: false,
  browserClientHostedRemoteEnabled: false,
  artifactSharingEnabled: false,
  agentSkillSharingEnabled: false,
  antigravityServerAutoUpdateEnabled: false,
  floatingTerminalEnabled: false,
  experimentalMobile: false,
  mobileEmulatorEnabled: false,
  codexManagedAccounts: [],
  activeCodexManagedAccountId: null,
  activeCodexManagedAccountIdsByRuntime: { host: null, wsl: {} },
  claudeManagedAccounts: [],
  activeClaudeManagedAccountId: null,
  activeClaudeManagedAccountIdsByRuntime: { host: null, wsl: {} },
  providerAccountOrder: {}
}

export function createSafeDefaultSettings(): GlobalSettings {
  return {
    ...getDefaultSettings('~'),
    theme: 'dark',
    ...FORCED_SAFE_SETTINGS
  }
}

function createTauriDefaultUIState(): PersistedUIState {
  return {
    ...getDefaultUIState(),
    featureTipsSeenIds: [...FEATURE_TIP_SEEN_IDS]
  }
}

function withSuppressedFeatureTips(ui: PersistedUIState): PersistedUIState {
  const merged: PersistedUIState = {
    ...createTauriDefaultUIState(),
    ...ui,
    featureInteractions: ui.featureInteractions ?? {},
    contextualToursSeenIds: ui.contextualToursSeenIds ?? []
  }
  const seen = new Set(merged.featureTipsSeenIds ?? [])
  for (const id of FEATURE_TIP_SEEN_IDS) {
    seen.add(id)
  }
  return { ...merged, featureTipsSeenIds: [...seen] }
}

export async function hydrateTauriPersistence(
  safeSettings: GlobalSettings = createSafeDefaultSettings()
): Promise<void> {
  if (!isTauriRuntime()) return
  await Promise.all([
    hydrateCoreKv(CORE_KV_KEYS.SETTINGS, SETTINGS_STORAGE_KEY, safeSettings),
    hydrateCoreKv(CORE_KV_KEYS.UI, UI_STORAGE_KEY, createTauriDefaultUIState()),
    hydrateCoreKv(CORE_KV_KEYS.SESSION, SESSION_STORAGE_KEY, getDefaultWorkspaceSession()),
    hydrateCoreKv(CORE_KV_KEYS.ONBOARDING, ONBOARDING_STORAGE_KEY, getDefaultOnboardingState()),
    hydrateCoreKv(
      CORE_KV_KEYS.KEYBINDINGS,
      KEYBINDINGS_STORAGE_KEY,
      createEmptyWebKeybindingDocument()
    )
  ])
}

function applySafeSettings(settings: GlobalSettings): GlobalSettings {
  return { ...settings, ...FORCED_SAFE_SETTINGS }
}

function reconcileAgentSettingsOnStart(settings: GlobalSettings): void {
  void syncCoreAgentSettings(settings, settings, {}, true).catch((err) => {
    console.warn('[tauri-settings] startup agent settings sync failed', err)
  })
}

function createTauriSessionApi(): PreloadApi['session'] {
  const readSession = (): Promise<WorkspaceSessionState> =>
    readCoreKv(CORE_KV_KEYS.SESSION, SESSION_STORAGE_KEY, getDefaultWorkspaceSession())

  return {
    get: readSession,
    listHostIds: async () => ['local'],
    set: async (state, _hostId, options) => {
      await writeCoreKv(CORE_KV_KEYS.SESSION, SESSION_STORAGE_KEY, state)
      return options?.carried
        ? { status: 'applied', relays: 'applied' }
        : { status: 'applied' }
    },
    patch: async (updates) => {
      const current = await readSession()
      await writeCoreKv(CORE_KV_KEYS.SESSION, SESSION_STORAGE_KEY, { ...current, ...updates })
    },
    patchEntries: async (entriesPatch) => {
      const current = await readSession()
      const whole = applyWorkspaceSessionEntriesPatch(current, entriesPatch)
      await writeCoreKv(CORE_KV_KEYS.SESSION, SESSION_STORAGE_KEY, { ...current, ...whole })
      return { status: 'applied' }
    },
    closeTerminalSurface: async () => undefined,
    flush: async () => undefined,
    confirmRehydration: async () => undefined,
    releaseRehydrationBarrier: async () => undefined,
    listPureClientFrozen: async () => [],
    readTerminalScrollback: async () => null
  }
}

export function createTauriSettingsStateApi(
  safeSettings: GlobalSettings
): Pick<PreloadApi, 'settings' | 'ui' | 'onboarding' | 'session'> {
  const settingsListeners = new Set<(updates: Partial<GlobalSettings>) => void>()
  let reconciledOnStart = false

  return {
    settings: {
      get: async () => {
        const settings = applySafeSettings(
          await readCoreKv(CORE_KV_KEYS.SETTINGS, SETTINGS_STORAGE_KEY, safeSettings)
        )
        if (!reconciledOnStart) {
          reconciledOnStart = true
          reconcileAgentSettingsOnStart(settings)
        }
        return settings
      },
      getSync: () =>
        applySafeSettings(readCoreKvSync(CORE_KV_KEYS.SETTINGS, SETTINGS_STORAGE_KEY, safeSettings)),
      set: async (updates) => {
        const current = await readCoreKv(CORE_KV_KEYS.SETTINGS, SETTINGS_STORAGE_KEY, safeSettings)
        const next = applySafeSettings({ ...current, ...updates })
        await writeCoreKv(CORE_KV_KEYS.SETTINGS, SETTINGS_STORAGE_KEY, next)
        await syncCoreAgentSettings(current, next, updates)
        for (const listener of settingsListeners) {
          listener(updates)
        }
        return next
      },
      listFonts: () => Promise.resolve([]),
      onChanged: (callback) => {
        settingsListeners.add(callback)
        return () => {
          settingsListeners.delete(callback)
        }
      }
    } as Partial<PreloadApi['settings']> as PreloadApi['settings'],
    ui: {
      ...createTauriUiEventsStub(),
      ...createTauriUiWindowApi(),
      get: async () =>
        withSuppressedFeatureTips(
          await readCoreKv(CORE_KV_KEYS.UI, UI_STORAGE_KEY, createTauriDefaultUIState())
        ),
      set: async (updates) => {
        const current = withSuppressedFeatureTips(
          await readCoreKv(CORE_KV_KEYS.UI, UI_STORAGE_KEY, createTauriDefaultUIState())
        )
        await writeCoreKv(CORE_KV_KEYS.UI, UI_STORAGE_KEY, { ...current, ...updates })
      },
      recordFeatureInteraction: async (id) => {
        const current = withSuppressedFeatureTips(
          await readCoreKv(CORE_KV_KEYS.UI, UI_STORAGE_KEY, createTauriDefaultUIState())
        )
        const existing = current.featureInteractions?.[id]
        const next: PersistedUIState = {
          ...current,
          featureInteractions: {
            ...current.featureInteractions,
            [id]: {
              firstInteractedAt: existing?.firstInteractedAt ?? Date.now(),
              interactionCount: (existing?.interactionCount ?? 0) + 1
            }
          }
        }
        await writeCoreKv(CORE_KV_KEYS.UI, UI_STORAGE_KEY, next)
        return next
      },
      getZoomLevel: () => 0,
      setZoomLevel: async () => undefined,
      onCommand: () => noopUnsubscribe
    } as Partial<PreloadApi['ui']> as PreloadApi['ui'],
    onboarding: {
      get: async () =>
        readCoreKv(CORE_KV_KEYS.ONBOARDING, ONBOARDING_STORAGE_KEY, getDefaultOnboardingState()),
      update: async (updates) => {
        const current = await readCoreKv(
          CORE_KV_KEYS.ONBOARDING,
          ONBOARDING_STORAGE_KEY,
          getDefaultOnboardingState()
        )
        const next = {
          ...current,
          ...updates,
          checklist: { ...current.checklist, ...updates.checklist }
        }
        await writeCoreKv(CORE_KV_KEYS.ONBOARDING, ONBOARDING_STORAGE_KEY, next)
        return next
      },
      getChatUiLaunchTipVariant: async () => 'none' as const
    } as Partial<PreloadApi['onboarding']> as PreloadApi['onboarding'],
    session: createTauriSessionApi()
  }
}
