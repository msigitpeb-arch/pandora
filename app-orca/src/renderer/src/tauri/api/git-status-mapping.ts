import type {
  GitBranchChangeEntry,
  GitBranchCompareResult,
  GitDiffResult
} from '../../../../shared/git/diff/git-diff-compare-types'
import type { GitHistoryItem, GitHistoryResult } from '../../../../shared/git/history/git-history-types'
import type {
  GitBranchChangeStatus,
  GitConflictKind,
  GitFileStatus,
  GitStatusEntry,
  GitStatusResult,
  GitUpstreamStatus
} from '../../../../shared/git/status/git-status-types'

export interface CoreGitStatusEntry {
  path: string
  oldPath?: string
  index: string
  worktree: string
  conflicted: boolean
}

export interface CoreGitStatusResult {
  branch: string
  head: string
  upstream: string | null
  ahead: number
  behind: number
  entries: CoreGitStatusEntry[]
}

export interface CoreUpstreamStatusResult {
  upstream: string | null
  ahead: number
  behind: number
}

export interface CoreGitDiffResult {
  originalContent: string
  modifiedContent: string
  isBinary: boolean
}

export interface CoreCompareFileEntry {
  path: string
  status: string
  add: number
  del: number
}

export interface CoreBranchCompareResult {
  baseRef: string
  mergeBase: string
  ahead: number
  behind: number
  files: CoreCompareFileEntry[]
}

export interface CoreHistoryEntry {
  sha: string
  parents: string[]
  author: string
  email: string
  timestamp: number
  subject: string
}

const CONFLICT_MAP: Record<string, { kind: GitConflictKind; status: GitFileStatus }> = {
  DD: { kind: 'both_deleted', status: 'deleted' },
  AU: { kind: 'added_by_us', status: 'added' },
  UD: { kind: 'deleted_by_them', status: 'deleted' },
  UA: { kind: 'added_by_them', status: 'added' },
  DU: { kind: 'deleted_by_us', status: 'deleted' },
  AA: { kind: 'both_added', status: 'added' },
  UU: { kind: 'both_modified', status: 'modified' }
}

function mapPorcelainCode(code: string): GitFileStatus {
  switch (code) {
    case 'A':
      return 'added'
    case 'D':
      return 'deleted'
    case 'R':
      return 'renamed'
    case 'C':
      return 'copied'
    default:
      return 'modified'
  }
}

export function mapCoreStatusEntry(raw: CoreGitStatusEntry): GitStatusEntry[] {
  if (raw.conflicted) {
    const xy = `${raw.index}${raw.worktree}`
    const mapped = CONFLICT_MAP[xy] ?? { kind: 'both_modified', status: 'modified' }
    return [
      {
        path: raw.path,
        status: mapped.status,
        area: 'unstaged',
        conflictKind: mapped.kind,
        conflictStatus: 'unresolved',
        conflictStatusSource: 'git'
      }
    ]
  }
  if (raw.worktree === '?' || raw.index === '?') {
    return [{ path: raw.path, status: 'untracked', area: 'untracked' }]
  }
  const out: GitStatusEntry[] = []
  if (raw.index && raw.index !== '.') {
    out.push({
      path: raw.path,
      status: mapPorcelainCode(raw.index),
      area: 'staged',
      ...(raw.oldPath ? { oldPath: raw.oldPath } : {})
    })
  }
  if (raw.worktree && raw.worktree !== '.') {
    out.push({
      path: raw.path,
      status: mapPorcelainCode(raw.worktree),
      area: 'unstaged'
    })
  }
  return out
}

export function mapCoreUpstreamStatus(raw: CoreUpstreamStatusResult): GitUpstreamStatus {
  return {
    hasUpstream: Boolean(raw.upstream),
    ...(raw.upstream ? { upstreamName: raw.upstream } : {}),
    ahead: raw.ahead ?? 0,
    behind: raw.behind ?? 0
  }
}

export function mapCoreGitStatus(raw: CoreGitStatusResult): GitStatusResult {
  const entries = raw.entries.flatMap(mapCoreStatusEntry)
  const branch = raw.branch && raw.branch !== '(detached)' ? raw.branch : undefined
  return {
    entries,
    conflictOperation: 'unknown',
    ...(raw.head ? { head: raw.head } : {}),
    ...(branch ? { branch } : {}),
    upstreamStatus: mapCoreUpstreamStatus({
      upstream: raw.upstream,
      ahead: raw.ahead,
      behind: raw.behind
    })
  }
}

export function mapCoreGitDiff(raw: CoreGitDiffResult): GitDiffResult {
  if (raw.isBinary) {
    return {
      kind: 'binary',
      originalContent: '',
      modifiedContent: '',
      originalIsBinary: true,
      modifiedIsBinary: true
    }
  }
  return {
    kind: 'text',
    originalContent: raw.originalContent,
    modifiedContent: raw.modifiedContent,
    originalIsBinary: false,
    modifiedIsBinary: false
  }
}

function mapCompareStatus(code: string): GitBranchChangeStatus {
  switch (code) {
    case 'A':
      return 'added'
    case 'D':
      return 'deleted'
    case 'R':
      return 'renamed'
    case 'C':
      return 'copied'
    default:
      return 'modified'
  }
}

export function mapCoreBranchCompare(raw: CoreBranchCompareResult): GitBranchCompareResult {
  const entries: GitBranchChangeEntry[] = raw.files.map((file) => ({
    path: file.path,
    status: mapCompareStatus(file.status),
    added: file.add,
    removed: file.del
  }))
  return {
    summary: {
      baseRef: raw.baseRef,
      baseOid: null,
      compareRef: 'HEAD',
      headOid: null,
      mergeBase: raw.mergeBase || null,
      changedFiles: entries.length,
      commitsAhead: raw.ahead,
      commitsBehind: raw.behind,
      status: 'ready'
    },
    entries
  }
}

export function mapCoreBranchCompareError(baseRef: string, err: unknown): GitBranchCompareResult {
  const message = err instanceof Error ? err.message : String(err)
  const lower = message.toLowerCase()
  const status = lower.includes('unborn') || lower.includes('needed a single revision')
    ? 'unborn-head'
    : lower.includes('merge base') || lower.includes('not something we can merge')
      ? 'no-merge-base'
      : lower.includes('invalid') || lower.includes('unknown revision') || lower.includes('bad revision')
        ? 'invalid-base'
        : 'error'
  return {
    summary: {
      baseRef,
      baseOid: null,
      compareRef: 'HEAD',
      headOid: null,
      mergeBase: null,
      changedFiles: 0,
      status,
      errorMessage: message
    },
    entries: []
  }
}

export function mapCoreHistoryResult(
  raw: CoreHistoryEntry[],
  limit: number,
  skip?: number
): GitHistoryResult {
  const items: GitHistoryItem[] = raw.map((entry) => ({
    id: entry.sha,
    parentIds: entry.parents,
    subject: entry.subject,
    message: entry.subject,
    displayId: entry.sha.slice(0, 7),
    author: entry.author,
    authorEmail: entry.email,
    timestamp: entry.timestamp * 1000
  }))
  return {
    items,
    hasIncomingChanges: false,
    hasOutgoingChanges: false,
    hasMore: raw.length >= limit,
    limit,
    ...(skip !== undefined ? { skip } : {})
  }
}
