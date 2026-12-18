import type { WorktreeApi } from '../../../../preload/api/workspaces/worktree-api'
import type {
  HostQualifiedDetectedWorktreeResult,
  LegacyDetectedWorktreeRequest,
  ListDetectedWorktreesArgs,
  ProviderRequestId
} from '../../../../shared/worktree/catalog/detected-worktree-provider-contract'
import type {
  CreateWorktreeArgs,
  CreateWorktreeResult,
  RemoveWorktreeResult
} from '../../../../shared/worktree/create-types'
import type { WorktreeMeta } from '../../../../shared/worktree/meta-types'
import type { WorktreeRemovalRefusedReply } from '../../../../shared/worktree/removal/structured-session-teardown-refusal'
import type { DetectedWorktreeListResult, GitStatusMetadataChangedEvent, Worktree } from '../../../../shared/worktree/types'
import { coreCall, isTauriRuntime, onCoreEvent } from '../core/core-client'
import { META_KEYS, updateMetaBlob } from '../core/meta-store'
import { subscribeCoreGitFsChanged } from './fs-api'
import { subscribeCoreGitChanged } from './git-api'
import {
  createDebouncedWorktreeNotifier,
  registerWorktreeRepoPath,
  resolveRepoIdForWorktreePath
} from './git-change-signal'
import { clearBoundPaneByPtyId } from './pty-window-tab-registry'
import {
  isRootOrch,
  parseWorktreeId,
  resolveRootWorktreeId
} from './worktree-orch-id'
import {
  type CoreOrch,
  type WorktreeMetaStore,
  DEFAULT_WORKTREE_META,
  buildWorktreeRecord,
  fetchDetectedList,
  normalizePath,
  toFullBranchRef
} from './worktrees-mapping'
import { createWorktreeUnsupportedApi } from './worktrees-unsupported'

export { toFullBranchRef }
export type { WorktreeMetaStore }

export function computeBranchName(args: CreateWorktreeArgs): string {
  const override = args.branchNameOverride?.trim()
  if (override) return override
  const cleaned = args.name
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^a-zA-Z0-9._/-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/\/+/g, '/')
    .replace(/^[-/.]+|[-/.]+$/g, '')
  return cleaned || 'worktree'
}

function wrapHostQualified(
  providerRequestId: ProviderRequestId,
  repoId: string,
  status: 'complete' | 'non-authoritative',
  result: DetectedWorktreeListResult
): HostQualifiedDetectedWorktreeResult {
  return {
    status,
    providerRequestId,
    repoId,
    authority: { kind: 'local', executionHostId: 'local' },
    result
  }
}

async function listDetected(
  args: ListDetectedWorktreesArgs
): Promise<HostQualifiedDetectedWorktreeResult | DetectedWorktreeListResult>
async function listDetected(args: LegacyDetectedWorktreeRequest): Promise<DetectedWorktreeListResult>
async function listDetected(
  args: ListDetectedWorktreesArgs | LegacyDetectedWorktreeRequest
): Promise<HostQualifiedDetectedWorktreeResult | DetectedWorktreeListResult> {
  const providerRequestId = 'providerRequestId' in args ? args.providerRequestId : undefined
  if (!isTauriRuntime()) {
    const empty: DetectedWorktreeListResult = {
      repoId: args.repoId,
      authoritative: false,
      source: 'session-fallback',
      worktrees: []
    }
    return providerRequestId
      ? wrapHostQualified(providerRequestId, args.repoId, 'non-authoritative', empty)
      : empty
  }

  const result = await fetchDetectedList(args.repoId)
  return providerRequestId
    ? wrapHostQualified(providerRequestId, args.repoId, 'complete', result)
    : result
}

function buildInitialWorktreeMeta(
  args: CreateWorktreeArgs,
  createdAt: number
): Partial<WorktreeMeta> {
  return {
    displayName: args.displayName ?? args.name,
    comment: args.comment ?? '',
    workspaceStatus: args.workspaceStatus,
    manualOrder: args.manualOrder,
    baseRef: args.baseBranch,
    createdWithAgent: args.createdWithAgent,
    linkedItems: args.linkedItems,
    createdAt,
    lastActivityAt: createdAt
  }
}

async function createWorktree(args: CreateWorktreeArgs): Promise<CreateWorktreeResult> {
  const branch = computeBranchName(args)
  if (!isTauriRuntime()) {
    return {
      worktree: buildWorktreeRecord({
        repoId: args.repoId,
        path: '',
        branch,
        isMainWorktree: false,
        defaultDisplayName: args.displayName ?? args.name
      })
    }
  }

  const params: Record<string, unknown> = {
    project_id: Number(args.repoId),
    name: args.name,
    branch,
    start: false
  }
  if (args.baseBranch) params.base = args.baseBranch
  if (args.isOrchestrator !== undefined) params.is_orchestrator = Boolean(args.isOrchestrator)

  const orch = await coreCall<CoreOrch>('orch.create', params)
  registerWorktreeRepoPath(orch.worktree_path, args.repoId)
  const orches = await coreCall<CoreOrch[]>('orch.list', {
    project_id: Number(args.repoId)
  }).catch(() => [])
  const roots = (Array.isArray(orches) ? orches : []).filter(isRootOrch)
  const id = resolveRootWorktreeId(args.repoId, orch, roots.length > 0 ? roots : [orch])
  const createdAt = orch.created_at * 1000
  const initialMeta = buildInitialWorktreeMeta(args, createdAt)
  await updateMetaBlob<WorktreeMetaStore>(META_KEYS.WORKTREES, DEFAULT_WORKTREE_META, (cur) => ({
    ...cur,
    [id]: { ...cur[id], ...initialMeta }
  }))

  return {
    worktree: buildWorktreeRecord({
      id,
      repoId: args.repoId,
      path: orch.worktree_path,
      branch: orch.branch ?? '',
      // A folder project's orchestrator has no branch and runs in the folder itself.
      isMainWorktree: !orch.branch,
      createdAt,
      defaultDisplayName: args.displayName ?? args.name,
      meta: initialMeta,
      isOrchestrator: Boolean(orch.is_orchestrator)
    })
  }
}

interface CorePaneSummary {
  id: number
  cwd?: string | null
}

function isPathInDir(cwd: string, dir: string): boolean {
  const cwdNorm = normalizePath(cwd.replace(/^\\\\\?\\/, ''))
  const dirNorm = normalizePath(dir.replace(/^\\\\\?\\/, ''))
  if (!cwdNorm || !dirNorm) return false
  return cwdNorm === dirNorm || cwdNorm.startsWith(`${dirNorm}/`)
}

async function stopWorktreePanes(worktreePath: string): Promise<void> {
  const panes = await coreCall<CorePaneSummary[]>('pane.list', {}).catch(() => [])
  if (!Array.isArray(panes)) return
  const matching = panes.filter(
    (p) => typeof p?.id === 'number' && typeof p.cwd === 'string' && isPathInDir(p.cwd, worktreePath)
  )
  if (matching.length === 0) return
  for (const pane of matching) {
    clearBoundPaneByPtyId(String(pane.id))
    await coreCall('pane.remove', { id: pane.id }).catch(() => {})
  }
  await new Promise<void>((resolve) => setTimeout(resolve, 300))
}

async function removeWorktree(args: {
  worktreeId: string
  force?: boolean
}): Promise<RemoveWorktreeResult | WorktreeRemovalRefusedReply> {
  if (!isTauriRuntime()) return {}
  const { repoId, path, orchId } = parseWorktreeId(args.worktreeId)
  const orches = await coreCall<CoreOrch[]>('orch.list', { project_id: Number(repoId) })
  const roots = (Array.isArray(orches) ? orches : []).filter(isRootOrch)
  const targetNorm = normalizePath(path)
  const match =
    orchId !== undefined
      ? roots.find((o) => o.id === orchId)
      : roots
          .filter((o) => normalizePath(o.worktree_path) === targetNorm)
          .sort((a, b) => a.id - b.id)[0]
  if (!match) {
    return {
      refused: {
        kind: 'worktree_structured_session_teardown_refused',
        observation: 'unverifiable'
      },
      message: 'Worktree ini bukan milik Pandora dan tidak dapat dihapus dari sini.'
    }
  }
  const matchNorm = normalizePath(match.worktree_path)
  const sharedWithSibling = roots.some(
    (o) => o.id !== match.id && normalizePath(o.worktree_path) === matchNorm
  )
  if (!sharedWithSibling) {
    await stopWorktreePanes(match.worktree_path)
  }
  await coreCall('orch.remove', { id: match.id, force: Boolean(args.force) })
  await updateMetaBlob<WorktreeMetaStore>(META_KEYS.WORKTREES, DEFAULT_WORKTREE_META, (cur) => {
    const next = { ...cur }
    delete next[args.worktreeId]
    return next
  })
  return { branchDeleted: false, branchDeleteOutcome: 'skipped' }
}

async function updateWorktreeMeta(args: {
  worktreeId: string
  updates: Partial<WorktreeMeta>
}): Promise<Worktree | null> {
  if (!isTauriRuntime()) return null
  const nextStore = await updateMetaBlob<WorktreeMetaStore>(
    META_KEYS.WORKTREES,
    DEFAULT_WORKTREE_META,
    (cur) => ({
      ...cur,
      [args.worktreeId]: { ...cur[args.worktreeId], ...args.updates }
    })
  )
  const { repoId, path } = parseWorktreeId(args.worktreeId)
  return buildWorktreeRecord({
    repoId,
    path,
    branch: '',
    isMainWorktree: false,
    meta: nextStore[args.worktreeId]
  })
}

function subscribeWorktreeChanges(callback: (data: { repoId: string }) => void): () => void {
  const unsubChanged = onCoreEvent<{ orchestrator?: { project_id?: number } }>(
    'orch_changed',
    (data) => {
      const pid = data?.orchestrator?.project_id
      if (pid !== undefined) callback({ repoId: String(pid) })
    }
  )
  const unsubRemoved = onCoreEvent<{ project_id?: number }>('orch_removed', (data) => {
    if (data?.project_id !== undefined) callback({ repoId: String(data.project_id) })
  })
  return () => {
    unsubChanged()
    unsubRemoved()
  }
}

function subscribeGitStatusMetadataChanges(
  callback: (data: GitStatusMetadataChangedEvent) => void
): () => void {
  let disposed = false
  const debouncer = createDebouncedWorktreeNotifier((worktreePath) => {
    void resolveRepoIdForWorktreePath(worktreePath).then((repoId) => {
      if (!disposed && repoId) {
        callback({ repoId, worktreePaths: [worktreePath] })
      }
    })
  })
  const unsubGit = subscribeCoreGitChanged(debouncer.schedule)
  const unsubFs = subscribeCoreGitFsChanged(debouncer.schedule)
  return () => {
    disposed = true
    debouncer.dispose()
    unsubGit()
    unsubFs()
  }
}

export function createTauriWorktreesApi(): WorktreeApi {
  return {
    ...createWorktreeUnsupportedApi(),
    listDetected,
    create: createWorktree,
    adoptProvisionedRoot: createWorktree,
    remove: removeWorktree,
    updateMeta: updateWorktreeMeta,
    onChanged: subscribeWorktreeChanges,
    onGitStatusMetadataChanged: subscribeGitStatusMetadataChanges
  }
}
