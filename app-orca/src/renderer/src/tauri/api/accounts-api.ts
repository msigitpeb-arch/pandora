import type { PreloadApi } from '../../../../preload/api-types'

export function createTauriAccountsApi(): Pick<
  PreloadApi,
  'claudeAccounts' | 'codexAccounts' | 'grokAccounts' | 'cursorAccounts' | 'copilotAccounts'
> {
  return {
    claudeAccounts: {
      list: async () => ({ accounts: [], activeAccountId: null })
    } as Partial<PreloadApi['claudeAccounts']> as PreloadApi['claudeAccounts'],
    codexAccounts: {
      list: async () => ({ accounts: [], activeAccountId: null })
    } as Partial<PreloadApi['codexAccounts']> as PreloadApi['codexAccounts'],
    grokAccounts: {
      getStatus: async () => ({ signedIn: false, email: null, teamId: null, tokenFresh: false, error: null })
    } as Partial<PreloadApi['grokAccounts']> as PreloadApi['grokAccounts'],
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
    } as Partial<PreloadApi['cursorAccounts']> as PreloadApi['cursorAccounts'],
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
    } as Partial<PreloadApi['copilotAccounts']> as PreloadApi['copilotAccounts']
  }
}
