import { invoke } from '@tauri-apps/api/core'
import type { RepositoryApi } from '../../../../preload/api/projects/repository-api'
import type {
  BaseRefDefaultResult,
  BaseRefSearchResult,
  Repo
} from '../../../../shared/repository/repo-types'
import { coreCall, isTauriRuntime, onCoreEvent } from '../core/core-client'
import { META_KEYS, readMetaBlob, updateMetaBlob } from '../core/meta-store'
import {
  clearProjectOriginCache,
  parseGitHubOriginUrl,
  rememberProjectOrigin
} from './github-remote'
import { fetchBranchesOrNullForFolder } from './repo-branches'

export type CoreProject = {
  id: number
  path: string
  name: string
  created_at: number
  kind?: 'git' | 'folder'
  branch?: string | null
  dirty?: boolean
  origin_url?: string | null
}

export type RepoMetaStore = {
  byId: Record<string, Partial<Repo>>
  order: string[]
}

const DEFAULT_REPO_META: RepoMetaStore = { byId: {}, order: [] }

const BADGE_PALETTE = [
  '#3b82f6',
  '#10b981',
  '#f59e0b',
  '#8b5cf6',
  '#ec4899',
  '#06b6d4',
  '#ef4444',
  '#84cc16'
] as const

export function pickBadgeColor(id: string): string {
  let hash = 0
  for (let i = 0; i < id.length; i += 1) {
    hash = (hash * 31 + id.charCodeAt(i)) >>> 0
  }
  return BADGE_PALETTE[hash % BADGE_PALETTE.length]
}

const avatarCache = new Map<string, Promise<string | null>>()

export function clearRepoAvatarCache(): void {
  avatarCache.clear()
  clearProjectOriginCache()
}

function getProjectAvatarDataUrl(projectId: string, originUrl: string): Promise<string | null> {
  const key = `${projectId}:${originUrl}`
  const existing = avatarCache.get(key)
  if (existing) return existing
  const pending = coreCall<{ data_url?: string | null }>('project.avatar', {
    project_id: Number(projectId)
  })
    .then((res) => (typeof res?.data_url === 'string' && res.data_url ? res.data_url : null))
    .catch(() => null)
  avatarCache.set(key, pending)
  return pending
}

export async function mapCoreProjectToRepo(
  project: CoreProject,
  meta?: Partial<Repo>
): Promise<Repo> {
  const id = String(project.id)
  rememberProjectOrigin(id, project.path, project.origin_url ?? null)
  const base: Repo = {
    ...meta,
    id,
    path: project.path,
    displayName: meta?.displayName ?? project.name,
    badgeColor: meta?.badgeColor ?? pickBadgeColor(id),
    addedAt: project.created_at * 1000,
    kind: project.kind ?? 'git',
    executionHostId: 'local',
    projectGroupId: meta?.projectGroupId ?? null
  }
  if (meta?.repoIcon !== undefined || !project.origin_url) {
    return base
  }
  const slug = parseGitHubOriginUrl(project.origin_url)
  if (!slug) {
    return base
  }
  const dataUrl = await getProjectAvatarDataUrl(id, project.origin_url)
  if (!dataUrl) {
    return base
  }
  return {
    ...base,
    repoIcon: {
      type: 'image',
      source: 'github',
      src: dataUrl,
      label: `${slug.owner}/${slug.repo}`
    }
  }
}

function sortReposByOrder(repos: Repo[], order: string[]): Repo[] {
  if (order.length === 0) return repos
  const rank = new Map(order.map((id, idx) => [id, idx]))
  return [...repos].sort((a, b) => {
    const ra = rank.get(a.id)
    const rb = rank.get(b.id)
    if (ra !== undefined && rb !== undefined) return ra - rb
    if (ra !== undefined) return -1
    if (rb !== undefined) return 1
    return 0
  })
}

function sanitizeRepoUpdates(
  current: Partial<Repo>,
  updates: Record<string, unknown>
): Partial<Repo> {
  const next: Record<string, unknown> = { ...current }
  for (const [key, value] of Object.entries(updates)) {
    if (value === null && key !== 'projectGroupId' && key !== 'repoIcon' && key !== 'upstream') {
      delete next[key]
    } else if (value !== undefined) {
      next[key] = value
    }
  }
  return next as Partial<Repo>
}

async function listRepos(): Promise<Repo[]> {
  if (!isTauriRuntime()) return []
  const [projects, metaStore] = await Promise.all([
    coreCall<CoreProject[]>('project.list', {}),
    readMetaBlob<RepoMetaStore>(META_KEYS.REPOS, DEFAULT_REPO_META)
  ])
  const repos = await Promise.all(
    projects.map((p) => mapCoreProjectToRepo(p, metaStore.byId[String(p.id)]))
  )
  return sortReposByOrder(repos, metaStore.order)
}

async function addRepo(args: {
  path: string
  kind?: 'git' | 'folder'
  displayName?: string
}): Promise<{ repo: Repo } | { error: string }> {
  if (!isTauriRuntime()) {
    return { error: 'Tauri runtime tidak tersedia' }
  }
  try {
    const params: Record<string, unknown> = { path: args.path }
    if (args.kind) params.kind = args.kind
    if (args.displayName) params.name = args.displayName
    const project = await coreCall<CoreProject>('project.add', params)
    const id = String(project.id)
    const metaStore = args.displayName
      ? await updateMetaBlob<RepoMetaStore>(META_KEYS.REPOS, DEFAULT_REPO_META, (cur) => ({
          ...cur,
          byId: {
            ...cur.byId,
            [id]: { ...cur.byId[id], displayName: args.displayName }
          }
        }))
      : await readMetaBlob<RepoMetaStore>(META_KEYS.REPOS, DEFAULT_REPO_META)
    return { repo: await mapCoreProjectToRepo(project, metaStore.byId[id]) }
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : String(err) }
  }
}

async function openDirectoryDialog(multiple: boolean): Promise<string | string[] | null> {
  if (!isTauriRuntime()) return null
  return invoke<string | string[] | null>('plugin:dialog|open', {
    options: { directory: true, multiple }
  })
}

async function pickFolder(): Promise<string | null> {
  const res = await openDirectoryDialog(false)
  if (Array.isArray(res)) return res[0] ?? null
  return res ?? null
}

async function pickFolders(): Promise<string[]> {
  const res = await openDirectoryDialog(true)
  if (!res) return []
  return Array.isArray(res) ? res : [res]
}

async function updateRepo(
  args: Parameters<RepositoryApi['update']>[0]
): Promise<Repo> {
  const fallback: Repo = {
    id: args.repoId,
    path: '',
    displayName: args.updates.displayName ?? '',
    badgeColor: args.updates.badgeColor ?? pickBadgeColor(args.repoId),
    addedAt: 0,
    kind: args.updates.kind ?? 'git',
    executionHostId: 'local'
  }
  if (!isTauriRuntime()) {
    return { ...fallback, ...sanitizeRepoUpdates({}, args.updates as Record<string, unknown>) }
  }
  await updateMetaBlob<RepoMetaStore>(META_KEYS.REPOS, DEFAULT_REPO_META, (cur) => ({
    ...cur,
    byId: {
      ...cur.byId,
      [args.repoId]: sanitizeRepoUpdates(
        cur.byId[args.repoId] ?? {},
        args.updates as Record<string, unknown>
      )
    }
  }))
  const repos = await listRepos()
  return repos.find((r) => r.id === args.repoId) ?? fallback
}

async function reorderRepos(orderedIds: string[]): Promise<{ status: 'applied' | 'rejected' }> {
  if (!isTauriRuntime()) return { status: 'applied' }
  await updateMetaBlob<RepoMetaStore>(META_KEYS.REPOS, DEFAULT_REPO_META, (cur) => ({
    ...cur,
    order: [...orderedIds]
  }))
  return { status: 'applied' }
}

async function getBaseRefDefault(args: { repoId: string }): Promise<BaseRefDefaultResult> {
  if (!isTauriRuntime()) return { defaultBaseRef: null, remoteCount: 0 }
  const res = await fetchBranchesOrNullForFolder(args.repoId)
  if (!res) return { defaultBaseRef: null, remoteCount: 0 }
  return {
    defaultBaseRef: res.current ?? res.branches[0] ?? null,
    remoteCount: 0
  }
}

async function searchBaseRefs(args: {
  repoId: string
  query: string
  limit?: number
}): Promise<string[]> {
  if (!isTauriRuntime()) return []
  const res = await fetchBranchesOrNullForFolder(args.repoId)
  if (!res) return []
  const q = args.query.trim().toLowerCase()
  const filtered = q
    ? res.branches.filter((b) => b.toLowerCase().includes(q))
    : res.branches
  return args.limit !== undefined ? filtered.slice(0, args.limit) : filtered
}

async function searchBaseRefDetails(args: {
  repoId: string
  query: string
  limit?: number
}): Promise<BaseRefSearchResult[]> {
  const branches = await searchBaseRefs(args)
  return branches.map((b) => ({ refName: b, localBranchName: b }))
}

export function createTauriReposApi(): RepositoryApi {
  return {
    list: listRepos,
    listWslMoved: async () => [],
    listHostCatalogSnapshots: async () => ({}),
    add: addRepo,
    removeForHost: async ({ repoId }) => {
      if (!isTauriRuntime()) return
      await coreCall('project.remove', { id: Number(repoId) })
      for (const key of avatarCache.keys()) {
        if (key.startsWith(`${repoId}:`)) avatarCache.delete(key)
      }
      await updateMetaBlob<RepoMetaStore>(META_KEYS.REPOS, DEFAULT_REPO_META, (cur) => {
        const nextById = { ...cur.byId }
        delete nextById[repoId]
        return {
          byId: nextById,
          order: cur.order.filter((id) => id !== repoId)
        }
      })
    },
    reorder: ({ orderedIds }) => reorderRepos(orderedIds),
    reorderForHost: ({ orderedIds }) => reorderRepos(orderedIds),
    update: updateRepo,
    pickFolder,
    pickFolders,
    pickDirectory: pickFolder,
    clone: async () => {
      throw new Error('Clone belum didukung di mode Tauri')
    },
    checkCloneTarget: async (args) => ({
      status: 'taken',
      folderName: args.folderName ?? 'repo',
      reason: 'not-empty',
      suggestedFolderName: null
    }),
    cloneAbort: async () => undefined,
    create: async () => ({
      error: 'Create repository belum didukung di mode Tauri',
      errorCode: 'gitInitFailed'
    }),
    isGitAvailable: async () => true,
    getDefaultCreateProjectParent: async () => '',
    onCloneProgress: () => () => {},
    getBaseRefDefault,
    searchBaseRefs,
    searchBaseRefDetails,
    onChanged: (callback) => onCoreEvent('project_changed', () => callback())
  }
}
