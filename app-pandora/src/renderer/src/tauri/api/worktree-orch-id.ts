const ORCH_SUFFIX_RE = /#orch-(\d+)$/

export type ParsedWorktreeId = {
  repoId: string
  path: string
  orchId?: number
}

function normalizePathKey(p: string): string {
  return p.replace(/^\\\\\?\\/, '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
}

export function buildWorktreeId(repoId: string, path: string, orchId?: number): string {
  const base = `${repoId}::${path}`
  return orchId !== undefined ? `${base}#orch-${orchId}` : base
}

export function parseWorktreeId(worktreeId: string): ParsedWorktreeId {
  const sep = worktreeId.indexOf('::')
  const repoId = sep === -1 ? '' : worktreeId.slice(0, sep)
  const rest = sep === -1 ? worktreeId : worktreeId.slice(sep + 2)
  const match = ORCH_SUFFIX_RE.exec(rest)
  if (!match) return { repoId, path: rest }
  const orchId = Number(match[1])
  return {
    repoId,
    path: rest.slice(0, match.index),
    ...(Number.isSafeInteger(orchId) && orchId > 0 ? { orchId } : {})
  }
}

export function isRootOrch(orch: { parent_id?: number | null }): boolean {
  return orch.parent_id == null
}

export function resolveRootWorktreeId(
  repoId: string,
  orch: { id: number; worktree_path: string },
  roots: ReadonlyArray<{ id: number; worktree_path: string }>
): string {
  const target = normalizePathKey(orch.worktree_path)
  let minId = orch.id
  for (const r of roots) {
    if (normalizePathKey(r.worktree_path) === target && r.id < minId) {
      minId = r.id
    }
  }
  return orch.id === minId
    ? buildWorktreeId(repoId, orch.worktree_path)
    : buildWorktreeId(repoId, orch.worktree_path, orch.id)
}
