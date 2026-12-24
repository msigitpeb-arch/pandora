import type { PreloadApi } from '../../../../preload/api-types'
import type { HostedReviewForBranchArgs } from '../../../../shared/source-control/hosted-review/hosted-review-contracts'
import { noopUnsubscribe } from '../../web/preload-api/web-storage'
import { coreCall, isTauriRuntime } from '../core/core-client'
import {
  lookupProjectOrigin,
  parseGitHubOriginUrl,
  rememberProjectOrigin
} from './github-remote'

const RATE_LIMIT_UNAVAILABLE = {
  ok: false as const,
  error: 'Rate limits are not available in Pandora.'
}

interface CoreProjectOriginEntry {
  id: number
  path: string
  origin_url?: string | null
}

async function resolveGitHubRepoSlug(args: {
  repoPath: string
  repoId?: string
}): Promise<{ owner: string; repo: string; host?: string } | null> {
  if (!isTauriRuntime()) return null
  let originUrl = lookupProjectOrigin(args)
  if (originUrl === undefined) {
    try {
      const projects = await coreCall<CoreProjectOriginEntry[]>('project.list', {})
      if (Array.isArray(projects)) {
        for (const project of projects) {
          if (project && project.id !== undefined && typeof project.path === 'string') {
            rememberProjectOrigin(String(project.id), project.path, project.origin_url ?? null)
          }
        }
        originUrl = lookupProjectOrigin(args)
      }
    } catch {
      return null
    }
  }
  const parsed = parseGitHubOriginUrl(originUrl)
  return parsed ? { owner: parsed.owner, repo: parsed.repo, host: 'github.com' } : null
}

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
    repoSlug: resolveGitHubRepoSlug,
    repoUpstream: async () => null,
    prForBranch: async () => null,
    refreshPRNow: async () => ({ kind: 'no-pr' as const, fetchedAt: 0 }),
    enqueuePRRefresh: async () => false,
    reportVisiblePRRefreshCandidates: async () => false,
    onPRRefreshEvent: () => noopUnsubscribe,
    onPRRefreshBackendReady: () => noopUnsubscribe,
    prChecks: async () => [],
    prCheckDetails: async () => null,
    prComments: async () => [],
    rateLimit: async () => RATE_LIMIT_UNAVAILABLE
  } as Partial<PreloadApi['gh']> as PreloadApi['gh']
}

function createTauriGitlabApi(): PreloadApi['gl'] {
  return {
    rateLimit: async () => RATE_LIMIT_UNAVAILABLE
  } as Partial<PreloadApi['gl']> as PreloadApi['gl']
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
  'hooks' | 'gh' | 'gl' | 'hostedReview'
> {
  return {
    hooks: createTauriHooksApi(),
    gh: createTauriGithubApi(),
    gl: createTauriGitlabApi(),
    hostedReview: createTauriHostedReviewApi()
  }
}
