import { coreCall, isTauriRuntime } from '../core/core-client'
import { type CoreOrch, normalizePath, parseWorktreeId } from '../api/worktrees-mapping'

const sessionToOrchId = new Map<string, number>()
const revisionsByOrch = new Map<number, Map<string, number>>()
const maxSeqByOrch = new Map<number, number>()

function cleanPath(p: string): string {
  return normalizePath(p.replace(/^\\\\\?\\/, ''))
}

export function stripWorktreeSelectorPrefix(selector: string): string {
  const trimmed = selector.trim()
  return trimmed.startsWith('id:') ? trimmed.slice(3) : trimmed
}

export async function resolveOrchByWorktree(worktreeSelector: string): Promise<CoreOrch | null> {
  if (!isTauriRuntime()) return null
  const { repoId, path } = parseWorktreeId(stripWorktreeSelectorPrefix(worktreeSelector))
  const projectId = Number(repoId)
  if (!repoId || !Number.isInteger(projectId) || projectId <= 0 || !path) {
    return null
  }
  const orches = await coreCall<CoreOrch[]>('orch.list', { project_id: projectId })
  if (!Array.isArray(orches)) return null
  const target = cleanPath(path)
  return (
    orches.find(
      (orch) => typeof orch.worktree_path === 'string' && cleanPath(orch.worktree_path) === target
    ) ?? null
  )
}

export function registerSession(orchId: number, aliasSessionId?: string): void {
  sessionToOrchId.set(String(orchId), orchId)
  if (aliasSessionId && aliasSessionId.trim().length > 0) {
    sessionToOrchId.set(aliasSessionId, orchId)
  }
}

export function resolveOrchId(sessionId: string): number | null {
  const mapped = sessionToOrchId.get(sessionId)
  if (mapped !== undefined) return mapped
  if (/^\d+$/.test(sessionId)) {
    const parsed = Number(sessionId)
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null
  }
  return null
}

function getOrCreateRevisionMap(orchId: number): Map<string, number> {
  let map = revisionsByOrch.get(orchId)
  if (!map) {
    map = new Map()
    revisionsByOrch.set(orchId, map)
  }
  return map
}

export function ensureItemRevision(orchId: number, itemId: string): number {
  const map = getOrCreateRevisionMap(orchId)
  const existing = map.get(itemId)
  if (existing !== undefined) return existing
  map.set(itemId, 1)
  return 1
}

export function nextItemRevision(orchId: number, itemId: string): number {
  const map = getOrCreateRevisionMap(orchId)
  const next = (map.get(itemId) ?? 0) + 1
  map.set(itemId, next)
  return next
}

export function noteOrchSequence(orchId: number, seq: number): number {
  const next = Math.max(maxSeqByOrch.get(orchId) ?? 0, seq)
  maxSeqByOrch.set(orchId, next)
  return next
}

export function getOrchSequence(orchId: number): number {
  return maxSeqByOrch.get(orchId) ?? 0
}

export function resetAgentSessionRegistryForTests(): void {
  sessionToOrchId.clear()
  revisionsByOrch.clear()
  maxSeqByOrch.clear()
}
