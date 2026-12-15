import type { PreloadApi } from '../../../../preload/api-types'
import { createWebPluginsApi } from '../../web/preload-api/host-capabilities/web-plugins-api'
import { noopUnsubscribe } from '../../web/preload-api/web-storage'

export function createTauriBootStubsApi(): Pick<
  PreloadApi,
  | 'plugins'
  | 'nativeChat'
  | 'ephemeralVm'
  | 'workspaceCleanup'
  | 'workspaceSpace'
  | 'cache'
  | 'skills'
  | 'emulator'
  | 'backgroundWorker'
  | 'legacyRelayBridge'
  | 'wslMove'
  | 'wslDriveUnc'
  | 'avatarGeneration'
  | 'codexConfigSync'
  | 'appIcon'
> {
  return {
    plugins: {
      ...createWebPluginsApi(),
      list: async () => [],
      listLanguagePacks: async () => [],
      listThemes: async () => [],
      listTerminalThemes: async () => [],
      listIconThemes: async () => [],
      listSyntaxes: async () => [],
      listMarketplaces: async () => [],
      listMarketplacePlugins: async () => [],
      onChanged: () => noopUnsubscribe,
      onViewRequest: () => noopUnsubscribe,
      onOpenHttpLink: () => noopUnsubscribe,
      onInstallCountsChanged: () => noopUnsubscribe,
      onAutoUpdateChanged: () => noopUnsubscribe,
      onStatusBarChanged: () => noopUnsubscribe,
      statusBarState: async () => ({}),
      takeRequiredPluginFailures: async () => ({ pluginKeys: [], notify: false })
    } as Partial<PreloadApi['plugins']> as PreloadApi['plugins'],
    nativeChat: {
      publishVisualGuestTheme: () => {}
    } as Partial<PreloadApi['nativeChat']> as PreloadApi['nativeChat'],
    ephemeralVm: {
      listRecipes: async () => ({ status: 'ok', repoPath: null, recipes: [], diagnostics: [] }),
      listRecipeCatalog: async () => [],
      listCredentialEnvNames: async () => [],
      listRuntimes: async () => [],
      listPendingCheckouts: async () => [],
      publishPendingCheckouts: () => {},
      onProvisionEvent: () => noopUnsubscribe,
      onRuntimesChanged: () => noopUnsubscribe,
      onPendingCheckoutsChanged: () => noopUnsubscribe
    } as Partial<PreloadApi['ephemeralVm']> as PreloadApi['ephemeralVm'],
    workspaceCleanup: {
      getCachedScan: async () => null,
      onRunFinished: () => noopUnsubscribe
    } as Partial<PreloadApi['workspaceCleanup']> as PreloadApi['workspaceCleanup'],
    workspaceSpace: {
      getCachedAnalysis: async () => null,
      onProgress: () => noopUnsubscribe,
      onWindowStateRequested: () => noopUnsubscribe,
      onWindowClosed: () => noopUnsubscribe,
      onWindowState: () => noopUnsubscribe,
      onRevealWorktree: () => noopUnsubscribe,
      onWorktreeRefreshRequested: () => noopUnsubscribe,
      onIssueRefreshRequested: () => noopUnsubscribe,
      onWindowAnalysis: () => noopUnsubscribe
    } as Partial<PreloadApi['workspaceSpace']> as PreloadApi['workspaceSpace'],
    cache: {
      getGitHub: async () => ({ pr: {}, issue: {} }),
      setGitHub: async () => undefined
    },
    skills: {
      discover: async () => ({ skills: [], sources: [], scannedAt: 0 }),
      bundledPlan: async () => ({
        scope: 'global',
        homeDirectory: '~',
        skills: [],
        planDigest: '0'.repeat(64)
      }),
      deleteSupported: async () => false,
      listWslDistros: async () => [],
      onInstallProgress: () => noopUnsubscribe,
      onShareProgress: () => noopUnsubscribe
    } as Partial<PreloadApi['skills']> as PreloadApi['skills'],
    emulator: {
      onPaneFocus: () => noopUnsubscribe,
      onAutoAttach: () => noopUnsubscribe,
      onSessionEnded: () => noopUnsubscribe
    } as Partial<PreloadApi['emulator']> as PreloadApi['emulator'],
    backgroundWorker: {
      onPaused: () => noopUnsubscribe,
      onResumed: () => noopUnsubscribe,
      isPaused: async () => false,
      retry: async () => undefined
    },
    legacyRelayBridge: {
      listPanes: async () => [],
      onPanes: () => noopUnsubscribe,
      onData: () => noopUnsubscribe,
      onReplay: () => noopUnsubscribe,
      onExit: () => noopUnsubscribe
    } as Partial<PreloadApi['legacyRelayBridge']> as NonNullable<PreloadApi['legacyRelayBridge']>,
    wslMove: {
      listPendingRendererRewrites: async () => [],
      onProgress: () => noopUnsubscribe,
      onOrchestratorStatus: () => noopUnsubscribe,
      onOrchestratorSleptPanesRequest: () => noopUnsubscribe
    } as Partial<PreloadApi['wslMove']> as PreloadApi['wslMove'],
    wslDriveUnc: {
      listPendingRendererRewrites: async () => []
    } as Partial<PreloadApi['wslDriveUnc']> as PreloadApi['wslDriveUnc'],
    avatarGeneration: {
      capability: async () => ({ agents: [] }),
      generate: async () => ({ ok: false, error: 'unavailable' }),
      cancel: async () => undefined
    },
    codexConfigSync: {
      status: async () => ({ state: 'synced', reason: null, systemConfigPath: '' })
    },
    appIcon: {
      importCustom: async () => null,
      readCustomPreview: async () => null,
      removeCustom: async () => undefined
    }
  }
}
