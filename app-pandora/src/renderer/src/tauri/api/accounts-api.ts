import type { PreloadApi } from '../../../../preload/api-types'
import { createTauriAccountsUnsupportedApi } from './accounts-unsupported'

export function createTauriAccountsApi(): Pick<
  PreloadApi,
  | 'claudeAccounts'
  | 'codexAccounts'
  | 'antigravityAccounts'
  | 'grokAccounts'
  | 'cursorAccounts'
  | 'copilotAccounts'
> {
  return createTauriAccountsUnsupportedApi()
}
