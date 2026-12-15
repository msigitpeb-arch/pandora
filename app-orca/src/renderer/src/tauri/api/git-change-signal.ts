import { normalizeRuntimePathForComparison } from '../../../../shared/file-access/cross-platform-path'
import { coreCall, isTauriRuntime } from '../core/core-client'
import type { CoreFsChangedEvent } from './fs-mapping'
import type { CoreProject } from './repos-api'
import type { CoreDiscoveredResult, CoreOrch } from './worktrees-mapping'

export const GIT_CHANGE_DEBOUNCE_MS = 200

const GIT_METADATA_EXACT_RE =
  /(?:^|\/)\.git\/(?:head|index|packed-refs|merge_head|rebase_head|cherry_pick_head|revert_head)$/i
const GIT_METADATA_REFS_RE = /(?:^|\/)\.git\/refs(?:\/|$)/i

const repoIdByNormalizedPath = new Map<string, string>()
let pendingLookupPromise: Promise<void> | null = null

export interface DebouncedWorktreeNotifier {
  schedule: (worktreePath: string) => void
  dispose: () => void
}

export function normalizeWorktreePathKey(filePath: string): string {
  return normalizeRuntimePathForComparison(filePath.replace(/^\\\\\?\\/, ''))
}

export function isGitMetadataWatchPath(filePath: string): boolean {
  const normalized = filePath.replace(/\\/g, '/').replace(/^\.\//, '')
  return GIT_METADATA_EXACT_RE.test(normalized) || GIT_METADATA_REFS_RE.test(normalized)
}

export function hasGitMetadataFsChange(event: CoreFsChangedEvent): boolean {
  if (typeof event.rootPath !== 'string' || !event.rootPath.trim()) {
    return false
  }
  return (
    Array.isArray(event.paths) &&
    event.paths.some((p) => typeof p === 'string' && isGitMetadataWatchPath(p))
  )
}

export function registerWorktreeRepoPath(worktreePath: string, repoId: string): void {
  const trimmed = worktreePath.trim()
  if (!trimmed || !repoId) return
  repoIdByNormalizedPath.set(normalizeWorktreePathKey(trimmed), repoId)
}

export function clearWorktreeRepoPathCache(): void {
  repoIdByNormalizedPath.clear()
  pendingLookupPromise = null
}

async function registerProjectWorktreePaths(project: CoreProject): Promise<void> {
  const repoId = String(project.id)
  registerWorktreeRepoPath(project.path, repoId)
  const [orches, discovered] = await Promise.all([
    coreCall<CoreOrch[]>('orch.list', { project_id: project.id }).catch(() => []),
    coreCall<CoreDiscoveredResult>('project.discovered_worktrees', {
      project_id: project.id
    }).catch(() => ({ groups: [] }))
  ])
  for (const orch of Array.isArray(orches) ? orches : []) {
    registerWorktreeRepoPath(orch.worktree_path, repoId)
  }
  for (const group of discovered?.groups ?? []) {
    for (const wt of group.worktrees ?? []) {
      registerWorktreeRepoPath(wt.path, repoId)
    }
  }
}

async function refreshWorktreeRepoPathCache(): Promise<void> {
  if (!isTauriRuntime()) return
  const projects = await coreCall<CoreProject[]>('project.list', {}).catch(() => [])
  if (!Array.isArray(projects)) return
  await Promise.all(projects.map(registerProjectWorktreePaths))
}

export async function resolveRepoIdForWorktreePath(worktreePath: string): Promise<string | null> {
  const key = normalizeWorktreePathKey(worktreePath)
  const cached = repoIdByNormalizedPath.get(key)
  if (cached) return cached
  if (!pendingLookupPromise) {
    pendingLookupPromise = refreshWorktreeRepoPathCache().finally(() => {
      pendingLookupPromise = null
    })
  }
  await pendingLookupPromise
  return repoIdByNormalizedPath.get(key) ?? null
}

export function createDebouncedWorktreeNotifier(
  onNotify: (worktreePath: string) => void,
  delayMs = GIT_CHANGE_DEBOUNCE_MS
): DebouncedWorktreeNotifier {
  const timers = new Map<string, ReturnType<typeof setTimeout>>()

  return {
    schedule: (worktreePath: string) => {
      const trimmed = worktreePath.trim()
      if (!trimmed) return
      const key = normalizeWorktreePathKey(trimmed)
      const existing = timers.get(key)
      if (existing !== undefined) {
        clearTimeout(existing)
      }
      const timer = setTimeout(() => {
        timers.delete(key)
        onNotify(trimmed)
      }, delayMs)
      timers.set(key, timer)
    },
    dispose: () => {
      for (const timer of timers.values()) {
        clearTimeout(timer)
      }
      timers.clear()
    }
  }
}
