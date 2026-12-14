import type { PreloadApi } from '../../../../preload/api-types'
import type { RateLimitState } from '../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { noopUnsubscribe } from '../../web/preload-api/web-storage'

export function createEmptyRateLimitState(): RateLimitState {
  return {
    claude: null,
    codex: null,
    gemini: null,
    opencodeGo: null,
    kimi: null,
    minimax: null,
    grok: null,
    antigravity: null,
    cursor: null,
    copilot: null,
    zcode: null,
    muse: null,
    deepseek: null,
    minimaxCookieConfigured: false,
    minimaxApiKeyConfigured: false,
    opencodeGoApiKeyConfigured: false,
    grokAuthConfigured: false,
    cursorAuthConfigured: false,
    copilotAuthConfigured: false,
    zcodePlanApiKeyConfigured: false,
    deepseekApiKeyConfigured: false,
    claudeTarget: { runtime: 'host', wslDistro: null },
    codexTarget: { runtime: 'host', wslDistro: null },
    antigravityTarget: { runtime: 'host', wslDistro: null },
    inactiveClaudeAccounts: [],
    inactiveCodexAccounts: [],
    antigravityAccounts: [],
    inactiveAntigravityReads: []
  }
}

export function createTauriRateLimitsApi(): PreloadApi['rateLimits'] {
  const empty = async (): Promise<RateLimitState> => createEmptyRateLimitState()
  return {
    get: empty,
    refresh: empty,
    refreshOnOwnerReturn: async () => undefined,
    refreshCodexForTarget: empty,
    consumeCodexResetCredit: async () => ({
      outcome: 'nothingToReset',
      state: createEmptyRateLimitState()
    }),
    useClaudeResetGrant: async () => ({
      outcome: 'unavailable',
      state: createEmptyRateLimitState()
    }),
    refreshClaudeForTarget: empty,
    fetchInactiveClaudeAccounts: async () => undefined,
    fetchInactiveCodexAccounts: async () => undefined,
    fetchInactiveAntigravityAccounts: async () => undefined,
    refreshGrok: empty,
    refreshKimi: empty,
    refreshCursor: empty,
    refreshCopilot: empty,
    refreshOpenCodeGo: empty,
    refreshZcode: empty,
    refreshDeepSeek: empty,
    refreshAntigravity: empty,
    readUsageForRuntimeTarget: async () => null,
    readAntigravityUsageForTarget: async () => null,
    onUpdate: () => noopUnsubscribe,
    onUsageUpdate: () => noopUnsubscribe
  }
}
