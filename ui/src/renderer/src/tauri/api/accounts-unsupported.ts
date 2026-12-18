import type { PreloadApi } from '../../../../preload/api-types'
import { noopUnsubscribe } from '../../web/preload-api/web-storage'

export const PROVIDER_ACCOUNT_UNSUPPORTED_MESSAGE =
  'Pandora tidak mengelola akun provider. Login lewat CLI resmi (claude, codex, agy, ...) di terminal.'

function rejectUnsupported<T>(): Promise<T> {
  return Promise.reject(new Error(PROVIDER_ACCOUNT_UNSUPPORTED_MESSAGE))
}

function createClaudeAccountsStub(): PreloadApi['claudeAccounts'] {
  return {
    list: async () => ({
      accounts: [],
      activeAccountId: null,
      activeAccountIdsByRuntime: { host: null, wsl: {} }
    }),
    add: rejectUnsupported,
    cancelPendingLogin: rejectUnsupported,
    reauthenticate: rejectUnsupported,
    waitForSignInLink: async () => null,
    remove: rejectUnsupported,
    rename: rejectUnsupported,
    select: rejectUnsupported,
    moveUnheldRunningSessions: async () => undefined,
    onSelectedElsewhere: () => noopUnsubscribe
  }
}

function createCodexAccountsStub(): PreloadApi['codexAccounts'] {
  return {
    list: async () => ({
      accounts: [],
      activeAccountId: null,
      activeAccountIdsByRuntime: { host: null, wsl: {} }
    }),
    add: rejectUnsupported,
    cancelPendingLogin: rejectUnsupported,
    getPendingLoginUrl: async () => null,
    onPendingLoginUrlChanged: () => noopUnsubscribe,
    reauthenticate: rejectUnsupported,
    remove: rejectUnsupported,
    rename: rejectUnsupported,
    select: rejectUnsupported,
    listStalePanes: rejectUnsupported,
    listRecordedPaneLanes: async () => ({}),
    forgetStalePanes: rejectUnsupported
  }
}

function createAntigravityAccountsStub(): NonNullable<PreloadApi['antigravityAccounts']> {
  return {
    onSelectedElsewhere: () => noopUnsubscribe
  }
}

export function createTauriAccountsUnsupportedApi(): Pick<
  PreloadApi,
  | 'claudeAccounts'
  | 'codexAccounts'
  | 'antigravityAccounts'
  | 'grokAccounts'
  | 'cursorAccounts'
  | 'copilotAccounts'
> {
  return {
    claudeAccounts: createClaudeAccountsStub(),
    codexAccounts: createCodexAccountsStub(),
    antigravityAccounts: createAntigravityAccountsStub(),
    grokAccounts: {
      getStatus: async () => ({
        signedIn: false,
        email: null,
        teamId: null,
        tokenFresh: false,
        error: null
      })
    },
    cursorAccounts: {
      getStatus: async () => ({
        signedIn: false,
        email: null,
        displayName: null,
        credentialSource: null,
        planType: null,
        tokenFresh: false,
        error: null
      })
    },
    copilotAccounts: {
      getStatus: async () => ({
        signedIn: false,
        login: null,
        host: null,
        planType: null,
        source: null,
        mismatchLogin: null,
        error: null
      })
    }
  }
}
