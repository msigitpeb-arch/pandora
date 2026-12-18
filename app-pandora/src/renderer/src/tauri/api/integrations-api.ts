import type { PreloadApi } from '../../../../preload/api-types'
import { coreCall, isTauriRuntime } from '../core/core-client'
import { toOrcaAgentId } from './tauri-agent-catalog'

interface CoreAgentInfo {
  id: string
  installed?: boolean
}

async function checkGitInstalled(): Promise<boolean> {
  if (!isTauriRuntime()) return true
  try {
    const res = await coreCall<{ installed?: boolean; version?: string }>('preflight.git', {})
    return Boolean(res?.installed)
  } catch {
    return false
  }
}

async function fetchInstalledAgents(): Promise<string[]> {
  if (!isTauriRuntime()) return []
  const list = await coreCall<CoreAgentInfo[]>('agent.list', {})
  if (!Array.isArray(list)) return []
  const seen = new Set<string>()
  const result: string[] = []
  for (const item of list) {
    if (!item || item.installed !== true || typeof item.id !== 'string') continue
    const orcaId = toOrcaAgentId(item.id)
    if (orcaId && !seen.has(orcaId)) {
      seen.add(orcaId)
      result.push(orcaId)
    }
  }
  return result
}

async function refreshInstalledAgents() {
  if (!isTauriRuntime()) {
    return {
      agents: [],
      addedPathSegments: [],
      shellHydrationOk: false,
      pathSource: 'sync_seed_only' as const,
      pathFailureReason: 'spawn_error' as const
    }
  }
  try {
    const agents = await fetchInstalledAgents()
    return {
      agents,
      addedPathSegments: [],
      shellHydrationOk: true,
      pathSource: 'shell_hydrate' as const,
      pathFailureReason: 'none' as const
    }
  } catch {
    return {
      agents: [],
      addedPathSegments: [],
      shellHydrationOk: false,
      pathSource: 'sync_seed_only' as const,
      pathFailureReason: 'spawn_error' as const
    }
  }
}

export function createTauriIntegrationsApi(): Pick<PreloadApi, 'linear' | 'jira' | 'preflight'> {
  return {
    linear: {
      status: async () => ({ connected: false, viewer: null }),
      readStatus: async () => ({ connected: false, viewer: null }),
      onLinkedIssueUpdated: () => () => {}
    } as Partial<PreloadApi['linear']> as PreloadApi['linear'],
    jira: {
      status: async () => ({ connected: false, viewer: null }),
      readStatus: async () => ({ connected: false, viewer: null }),
      generateIssueSummary: async () => ({
        success: false,
        error: 'Pembuatan ringkasan Jira AI tidak tersedia di Pandora.'
      }),
      cancelGenerateIssueSummary: async () => undefined
    } as Partial<PreloadApi['jira']> as PreloadApi['jira'],
    preflight: {
      check: async () => ({
        git: { installed: await checkGitInstalled() },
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
      detectAgents: fetchInstalledAgents,
      refreshAgents: refreshInstalledAgents,
      onWslDistroRunning: () => () => {}
    } as Partial<PreloadApi['preflight']> as PreloadApi['preflight']
  }
}
