import type { PreloadApi } from '../../../../preload/api-types'
import type {
  UsageProviderApi,
  UsageProviderSnapshot,
  UsageQueryArgs
} from '../../../../preload/api/agent-usage/agent-usage-api'
import type {
  ClaudeUsageBreakdownKind,
  ClaudeUsageScanState,
  ClaudeUsageSnapshot,
  ClaudeUsageSummary
} from '../../../../shared/agent-usage/analytics/claude-usage-types'
import type {
  CodexUsageBreakdownKind,
  CodexUsageScanState,
  CodexUsageSnapshot,
  CodexUsageSummary
} from '../../../../shared/agent-usage/analytics/codex-usage-types'
import type {
  MuseUsageBreakdownKind,
  MuseUsageScanState,
  MuseUsageSnapshot,
  MuseUsageSummary
} from '../../../../shared/agent-usage/analytics/muse-usage-types'
import type {
  OpenCodeUsageBreakdownKind,
  OpenCodeUsageScanState,
  OpenCodeUsageSnapshot,
  OpenCodeUsageSummary
} from '../../../../shared/agent-usage/analytics/opencode-usage-types'
import { noopUnsubscribe } from '../../web/preload-api/web-storage'

type EmptySnapshot = UsageProviderSnapshot & { projectBreakdown: unknown[] }

function createEmptyUsageProvider<
  Snapshot extends EmptySnapshot,
  BreakdownKind
>(
  scanState: Snapshot['scanState'],
  createSummary: (args: UsageQueryArgs<Snapshot>) => Snapshot['summary']
): UsageProviderApi<Snapshot, BreakdownKind> {
  return {
    onConnectionChanged: () => noopUnsubscribe,
    getScanState: async () => scanState,
    setEnabled: async () => scanState,
    refresh: async () => scanState,
    getSnapshot: async (args) => {
      const snapshot: EmptySnapshot = {
        scanState,
        summary: createSummary(args),
        daily: [],
        modelBreakdown: [],
        projectBreakdown: [],
        recentSessions: []
      }
      return snapshot as Snapshot
    },
    getSummary: async (args) => createSummary(args),
    getDaily: async () => [],
    getBreakdown: async () => [],
    getRecentSessions: async () => []
  }
}

function createScanState<K extends string>(hasDataKey: K): {
  enabled: false
  isScanning: false
  lastScanStartedAt: null
  lastScanCompletedAt: null
  lastScanError: null
} & Record<K, false> {
  return {
    enabled: false,
    isScanning: false,
    lastScanStartedAt: null,
    lastScanCompletedAt: null,
    lastScanError: null,
    [hasDataKey]: false
  } as {
    enabled: false
    isScanning: false
    lastScanStartedAt: null
    lastScanCompletedAt: null
    lastScanError: null
  } & Record<K, false>
}

function createClaudeUsageStub(): PreloadApi['claudeUsage'] {
  const scanState: ClaudeUsageScanState = createScanState('hasAnyClaudeData')
  const buildSummary = (args: UsageQueryArgs<ClaudeUsageSnapshot>): ClaudeUsageSummary => ({
    scope: args.scope,
    range: args.range,
    sessions: 0,
    turns: 0,
    zeroCacheReadTurns: 0,
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    cacheReuseRate: null,
    estimatedCostUsd: null,
    hasUnpricedModels: false,
    topModel: null,
    topProject: null,
    hasAnyClaudeData: false
  })
  return createEmptyUsageProvider<ClaudeUsageSnapshot, ClaudeUsageBreakdownKind>(
    scanState,
    buildSummary
  )
}

function createCodexUsageStub(): PreloadApi['codexUsage'] {
  const scanState: CodexUsageScanState = createScanState('hasAnyCodexData')
  const buildSummary = (args: UsageQueryArgs<CodexUsageSnapshot>): CodexUsageSummary => ({
    scope: args.scope,
    range: args.range,
    sessions: 0,
    events: 0,
    inputTokens: 0,
    cachedInputTokens: 0,
    outputTokens: 0,
    reasoningOutputTokens: 0,
    totalTokens: 0,
    estimatedCostUsd: null,
    hasUnpricedModels: false,
    topModel: null,
    topProject: null,
    hasAnyCodexData: false
  })
  return createEmptyUsageProvider<CodexUsageSnapshot, CodexUsageBreakdownKind>(
    scanState,
    buildSummary
  )
}

function createOpenCodeUsageStub(): PreloadApi['openCodeUsage'] {
  const scanState: OpenCodeUsageScanState = createScanState('hasAnyOpenCodeData')
  const buildSummary = (args: UsageQueryArgs<OpenCodeUsageSnapshot>): OpenCodeUsageSummary => ({
    scope: args.scope,
    range: args.range,
    sessions: 0,
    events: 0,
    inputTokens: 0,
    cachedInputTokens: 0,
    outputTokens: 0,
    reasoningOutputTokens: 0,
    totalTokens: 0,
    estimatedCostUsd: null,
    topModel: null,
    topProject: null,
    hasAnyOpenCodeData: false
  })
  return createEmptyUsageProvider<OpenCodeUsageSnapshot, OpenCodeUsageBreakdownKind>(
    scanState,
    buildSummary
  )
}

function createMuseUsageStub(): PreloadApi['museUsage'] {
  const scanState: MuseUsageScanState = createScanState('hasAnyMuseData')
  const buildSummary = (args: UsageQueryArgs<MuseUsageSnapshot>): MuseUsageSummary => ({
    scope: args.scope,
    range: args.range,
    sessions: 0,
    events: 0,
    inputTokens: 0,
    cachedInputTokens: 0,
    outputTokens: 0,
    reasoningOutputTokens: 0,
    totalTokens: 0,
    topModel: null,
    topProject: null,
    hasAnyMuseData: false
  })
  return createEmptyUsageProvider<MuseUsageSnapshot, MuseUsageBreakdownKind>(scanState, buildSummary)
}

function createCredentialsUnsupportedApi(): Pick<
  PreloadApi,
  'opencodeGoCredentials' | 'minimaxCredentials' | 'zcodePlanCredentials' | 'deepseekCredentials'
> {
  const emptyOpenCode = async () => ({ apiKeyConfigured: false })
  const emptyMinimax = async () => ({
    configured: false,
    cookieConfigured: false,
    apiKeyConfigured: false,
    cookieProtection: null,
    apiKeyProtection: null,
    sessionCookieSupported: false
  })
  const emptyZcode = async () => ({
    detailsUnavailable: true,
    apiKeyConfigured: false,
    zcodeCliConfigured: false,
    apiKeyProtection: null
  })
  const emptyDeepseek = async () => ({
    apiKeyConfigured: false,
    envKeyConfigured: false,
    apiKeyProtection: null,
    detailsUnavailable: true
  })
  return {
    opencodeGoCredentials: {
      getStatus: emptyOpenCode,
      saveApiKey: emptyOpenCode,
      clearApiKey: emptyOpenCode
    },
    minimaxCredentials: {
      getStatus: emptyMinimax,
      saveCookie: emptyMinimax,
      clearCookie: emptyMinimax,
      saveApiKey: emptyMinimax,
      clearApiKey: emptyMinimax
    },
    zcodePlanCredentials: {
      getStatus: emptyZcode,
      saveApiKey: emptyZcode,
      clearApiKey: emptyZcode
    },
    deepseekCredentials: {
      getStatus: emptyDeepseek,
      saveApiKey: emptyDeepseek,
      clearApiKey: emptyDeepseek
    }
  }
}

export function createTauriUsageUnsupportedApi(): Pick<
  PreloadApi,
  | 'claudeUsage'
  | 'codexUsage'
  | 'openCodeUsage'
  | 'museUsage'
  | 'opencodeGoCredentials'
  | 'minimaxCredentials'
  | 'zcodePlanCredentials'
  | 'deepseekCredentials'
> {
  return {
    claudeUsage: createClaudeUsageStub(),
    codexUsage: createCodexUsageStub(),
    openCodeUsage: createOpenCodeUsageStub(),
    museUsage: createMuseUsageStub(),
    ...createCredentialsUnsupportedApi()
  }
}
