import { readAppVersion } from './app-version'
import type { PreloadApi } from '../../../../preload/api-types'
import { MAIN_WINDOW_KEY } from '../../../../shared/window-ownership/window-claims'
import { noopUnsubscribe } from '../../web/preload-api/web-storage'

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
    replyReleased: () => {},
    onBotOpen: () => noopUnsubscribe,
    consumePendingBotOpen: async () => null,
    onMoveRemoteFolderToNewWindow: () => noopUnsubscribe,
    onHeldInputSettled: () => noopUnsubscribe
  }
}

function createAppStub(): PreloadApi['app'] {
  return {
    getVersion: () => readAppVersion(),
    isPackaged: () => Promise.resolve(false),
    getWindowsAdministratorStatus: () => Promise.resolve(null),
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
    onKeyboardLayoutChanged: () => noopUnsubscribe,
    getSystemLanguageDetection: () => Promise.resolve(null),
    getKeyboardInputSourceId: () => Promise.resolve(null),
    stageBeforeUnloadSync: () => {},
    awaitBeforeUnloadCheckpoint: () => Promise.resolve(undefined),
    bunAotRuntime: (() => {
      const status = async () => ({
        state: 'unsupported' as const,
        activeInSession: false,
        supported: false,
        downloadedBytes: 0,
        totalBytes: null,
        error: null,
        binaryPath: null,
        stalledSeconds: 0
      })
      return {
        getStatus: status,
        install: status,
        cancel: status,
        remove: status,
        onProgress: () => noopUnsubscribe
      }
    })(),
    awaitGitEnvironmentStartupBarrier: () => Promise.resolve(undefined),
    prepareTerminalStartupRestoration: () => Promise.resolve(undefined),
    recoverLegacyWorkerTerminalsForRendererStartup: () => Promise.resolve(undefined),
    startupDiagnostic: () => Promise.resolve(undefined)
  } as Partial<PreloadApi['app']> as PreloadApi['app']
}

function createStarNagStub(): PreloadApi['starNag'] {
  return {
    onShow: () => noopUnsubscribe,
    onHide: () => noopUnsubscribe,
    dismiss: async () => undefined,
    later: async () => undefined,
    complete: async () => undefined,
    disable: async () => undefined,
    openWeb: async () => undefined,
    starOrca: async () => false,
    forceShow: async () => undefined,
    agentValueMoment: async () => ({ status: 'skipped' as const }),
    showAgentValueMoment: async () => undefined,
    onboardingCompleted: async () => undefined
  }
}

export function createTauriAppCoreApi(): Pick<
  PreloadApi,
  'app' | 'starNag' | 'ownership' | 'memory' | 'agentAwake' | 'stats'
> {
  return {
    app: createAppStub(),
    starNag: createStarNagStub(),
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
