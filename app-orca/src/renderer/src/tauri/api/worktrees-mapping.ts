import type { WorktreeMeta } from '../../../../shared/worktree/meta-types'
import type {
  DetectedWorktree,
  DetectedWorktreeListResult,
  Worktree,
  WorktreeOwnership
} from '../../../../shared/worktree/types'
import { coreCall } from '../core/core-client'
import { META_KEYS, readMetaBlob } from '../core/meta-store'
import { registerWorktreeRepoPath } from './git-change-signal'
import type { CoreProject } from './repos-api'

export type CoreOrch = {
  id: number
  project_id: number
  number?: number
  slug?: string
  name?: string
  agent?: string | null
  open_in?: string | null
  worktree_path: string
  branch?: string | null
  title?: string | null
  created_at: number
}

export type CoreDiscoveredGroup = {
  root: string
  worktrees: Array<{ path: string; branch?: string | null }>
}

export type CoreDiscoveredResult = {
  groups: CoreDiscoveredGroup[]
}

export type WorktreeMetaStore = Record<string, Partial<WorktreeMeta>>

export const DEFAULT_WORKTREE_META: WorktreeMetaStore = {}

export function normalizePath(p: string): string {
  return p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
}

export function basename(p: string): string {
  const parts = p.replace(/\\/g, '/').split('/').filter(Boolean)
  return parts[parts.length - 1] ?? p
}

export function toFullBranchRef(branch: string | null | undefined): string {
  if (!branch) return ''
  return branch.startsWith('refs/') ? branch : `refs/heads/${branch}`
}

export function parseWorktreeId(worktreeId: string): { repoId: string; path: string } {
  const sep = worktreeId.indexOf('::')
  if (sep === -1) return { repoId: '', path: worktreeId }
  return { repoId: worktreeId.slice(0, sep), path: worktreeId.slice(sep + 2) }
}

export function buildWorktreeRecord(params: {
  repoId: string
  path: string
  branch: string | null | undefined
  isMainWorktree: boolean
  createdAt?: number
  defaultDisplayName?: string
  meta?: Partial<WorktreeMeta>
}): Worktree {
  const { repoId, path, branch, isMainWorktree, createdAt, defaultDisplayName, meta } = params
  return {
    id: `${repoId}::${path}`,
    repoId,
    hostId: 'local',
    path,
    head: '',
    branch: toFullBranchRef(branch),
    isBare: false,
    isMainWorktree,
    displayName: meta?.displayName || defaultDisplayName || basename(path),
    comment: meta?.comment ?? '',
    linkedIssue: meta?.linkedIssue ?? null,
    linkedPR: meta?.linkedPR ?? null,
    linkedLinearIssue: meta?.linkedLinearIssue ?? null,
    linkedWorkItem: meta?.linkedWorkItem ?? null,
    isArchived: meta?.isArchived ?? false,
    isUnread: meta?.isUnread ?? false,
    isPinned: meta?.isPinned ?? false,
    sortOrder: meta?.sortOrder ?? 0,
    manualOrder: meta?.manualOrder,
    lastActivityAt: meta?.lastActivityAt ?? createdAt ?? 0,
    lastTerminalUseAt: meta?.lastTerminalUseAt,
    createdWithAgent: meta?.createdWithAgent,
    smartTier: meta?.smartTier,
    smartAt: meta?.smartAt,
    linkedItems: meta?.linkedItems,
    priorWorktreeIds: meta?.priorWorktreeIds,
    workspaceStatus: meta?.workspaceStatus,
    createdAt: meta?.createdAt ?? createdAt,
    baseRef: meta?.baseRef
  }
}

function toDetectedWorktree(wt: Worktree, ownership: WorktreeOwnership): DetectedWorktree {
  return { ...wt, ownership, selectedCheckout: false, visible: true }
}

function appendMainWorktree(
  repoId: string,
  project: CoreProject | undefined,
  metaStore: WorktreeMetaStore,
  seen: Set<string>,
  worktrees: DetectedWorktree[]
): void {
  if (!project) return
  registerWorktreeRepoPath(project.path, repoId)
  seen.add(normalizePath(project.path))
  const record = buildWorktreeRecord({
    repoId,
    path: project.path,
    branch: project.kind === 'folder' ? '' : project.branch,
    isMainWorktree: true,
    createdAt: project.created_at * 1000,
    defaultDisplayName: project.name,
    meta: metaStore[`${repoId}::${project.path}`]
  })
  worktrees.push(toDetectedWorktree(record, 'orca-managed'))
}

function appendOrchWorktrees(
  repoId: string,
  orches: CoreOrch[],
  metaStore: WorktreeMetaStore,
  seen: Set<string>,
  worktrees: DetectedWorktree[]
): void {
  for (const orch of orches) {
    registerWorktreeRepoPath(orch.worktree_path, repoId)
    const norm = normalizePath(orch.worktree_path)
    if (seen.has(norm)) continue
    seen.add(norm)
    const record = buildWorktreeRecord({
      repoId,
      path: orch.worktree_path,
      branch: orch.branch,
      isMainWorktree: false,
      createdAt: orch.created_at * 1000,
      defaultDisplayName: orch.title || orch.slug || orch.name || basename(orch.worktree_path),
      meta: metaStore[`${repoId}::${orch.worktree_path}`]
    })
    worktrees.push(toDetectedWorktree(record, 'orca-managed'))
  }
}

function appendDiscoveredWorktrees(
  repoId: string,
  discovered: CoreDiscoveredResult,
  metaStore: WorktreeMetaStore,
  seen: Set<string>,
  worktrees: DetectedWorktree[]
): void {
  for (const group of discovered.groups ?? []) {
    for (const item of group.worktrees ?? []) {
      registerWorktreeRepoPath(item.path, repoId)
      const norm = normalizePath(item.path)
      if (seen.has(norm)) continue
      seen.add(norm)
      const record = buildWorktreeRecord({
        repoId,
        path: item.path,
        branch: item.branch,
        isMainWorktree: false,
        meta: metaStore[`${repoId}::${item.path}`]
      })
      worktrees.push(toDetectedWorktree(record, 'external'))
    }
  }
}

export async function fetchDetectedList(repoId: string): Promise<DetectedWorktreeListResult> {
  const projectId = Number(repoId)
  const [projects, metaStore] = await Promise.all([
    coreCall<CoreProject[]>('project.list', {}),
    readMetaBlob<WorktreeMetaStore>(META_KEYS.WORKTREES, DEFAULT_WORKTREE_META)
  ])

  const project = projects.find((p) => String(p.id) === repoId)
  const seen = new Set<string>()
  const worktrees: DetectedWorktree[] = []
  appendMainWorktree(repoId, project, metaStore, seen, worktrees)

  if (project?.kind === 'folder') {
    return { repoId, repoKind: 'folder', authoritative: true, source: 'git', worktrees }
  }

  const [orches, discovered] = await Promise.all([
    coreCall<CoreOrch[]>('orch.list', { project_id: projectId }),
    coreCall<CoreDiscoveredResult>('project.discovered_worktrees', { project_id: projectId })
  ])
  appendOrchWorktrees(repoId, orches, metaStore, seen, worktrees)
  appendDiscoveredWorktrees(repoId, discovered, metaStore, seen, worktrees)
  return { repoId, repoKind: 'git', authoritative: true, source: 'git', worktrees }
}
