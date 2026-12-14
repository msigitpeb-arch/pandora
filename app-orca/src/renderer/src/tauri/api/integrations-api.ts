import type { PreloadApi } from '../../../../preload/api-types'

export function createTauriIntegrationsApi(): Pick<PreloadApi, 'linear' | 'jira' | 'preflight'> {
  return {
    linear: {
      status: async () => ({ connected: false, viewer: null }),
      readStatus: async () => ({ connected: false, viewer: null })
    } as Partial<PreloadApi['linear']> as PreloadApi['linear'],
    jira: {
      status: async () => ({ connected: false }),
      readStatus: async () => ({ connected: false })
    } as Partial<PreloadApi['jira']> as PreloadApi['jira'],
    preflight: {
      check: async () => ({
        git: { installed: false },
        gh: { installed: false, authenticated: false },
        glab: { installed: false, authenticated: false },
        bitbucket: { configured: false, authenticated: false, account: null },
        azureDevOps: {
          configured: false,
          authenticated: false,
          account: null,
          baseUrl: null,
          tokenConfigured: false
        },
        gitea: {
          configured: false,
          authenticated: false,
          account: null,
          baseUrl: null,
          tokenConfigured: false
        }
      }),
      refreshAgents: async () => ({
        agents: [],
        addedPathSegments: [],
        shellHydrationOk: false,
        pathSource: 'sync_seed_only' as const,
        pathFailureReason: 'spawn_error' as const
      })
    } as Partial<PreloadApi['preflight']> as PreloadApi['preflight']
  }
}
