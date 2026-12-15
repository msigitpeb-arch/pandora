import type { PreloadApi } from '../../../../preload/api-types'
import type { HostedReviewForBranchArgs } from '../../../../shared/source-control/hosted-review/hosted-review-contracts'
import { noopUnsubscribe } from '../../web/preload-api/web-storage'

function createTauriHooksApi(): PreloadApi['hooks'] {
  return {
    check: async () => ({
      status: 'ok' as const,
      hasHooks: false,
      hooks: null,
      mayNeedUpdate: false
    }),
    inspectSetupScriptImports: async () => [],
    readIssueCommand: async () => ({
      status: 'ok' as const,
      localContent: null,
      sharedContent: null,
      effectiveContent: null,
      localFilePath: '',
      source: 'none' as const
    }),
    writeIssueCommand: async () => undefined
  }
}

function createTauriGithubApi(): PreloadApi['gh'] {
  return {
    issue: async () => null,
    workItem: async () => null,
    workItemByOwnerRepo: async () => null,
    workItemDetails: async () => null,
    notifyWorkItemMutated: async () => false,
    listIssues: async () => [],
    countWorkItems: async () => 0,
    listWorkItems: async () => ({
      items: [],
      sources: {
        issues: null,
        prs: null,
        originCandidate: null,
        upstreamCandidate: null
      }
    }),
    listLabels: async () => [],
    listAssignableUsers: async () => [],
    onWorkItemMutated: () => noopUnsubscribe,
    viewer: async () => null,
    repoSlug: async () => null,
    repoUpstream: async () => null,
    prForBranch: async () => null,
    refreshPRNow: async () => ({ kind: 'no-pr' as const, fetchedAt: 0 }),
    enqueuePRRefresh: async () => false,
    reportVisiblePRRefreshCandidates: async () => false,
    onPRRefreshEvent: () => noopUnsubscribe,
    onPRRefreshBackendReady: () => noopUnsubscribe,
    prChecks: async () => [],
    prCheckDetails: async () => null,
    prComments: async () => []
  } as Partial<PreloadApi['gh']> as PreloadApi['gh']
}

function createTauriHostedReviewApi(): PreloadApi['hostedReview'] {
  const forBranch = (async (args: HostedReviewForBranchArgs) =>
    args.reportReadOutcome === true
      ? { review: null, readOutcome: 'cached' as const }
      : null) as PreloadApi['hostedReview']['forBranch']

  return {
    forBranch,
    getCreationEligibility: async () => ({
      provider: 'unsupported' as const,
      review: null,
      canCreate: false,
      blockedReason: 'unsupported_provider' as const,
      nextAction: null,
      reviewLookupOutcome: 'unavailable' as const
    })
  } as Partial<PreloadApi['hostedReview']> as PreloadApi['hostedReview']
}

export function createTauriHostedIntegrationsApi(): Pick<
  PreloadApi,
  'hooks' | 'gh' | 'hostedReview'
> {
  return {
    hooks: createTauriHooksApi(),
    gh: createTauriGithubApi(),
    hostedReview: createTauriHostedReviewApi()
  }
}
