export interface GitHubRemoteSlug {
  owner: string
  repo: string
  host?: string
}

const GITHUB_OWNER_PATTERN = /^[A-Za-z0-9-]{1,39}$/

function parseOwnerRepo(path: string): { owner: string; repo: string } | null {
  const trimmed = path.replace(/\/+$/, '')
  const parts = trimmed.split('/')
  if (parts.length !== 2) return null
  const [owner, rawRepo] = parts
  const repo = rawRepo.endsWith('.git') ? rawRepo.slice(0, -4) : rawRepo
  if (!GITHUB_OWNER_PATTERN.test(owner)) return null
  if (!repo || repo === '.' || repo === '..' || /\s/.test(repo)) return null
  return { owner, repo }
}

export function parseGitHubOriginUrl(
  raw: string | null | undefined
): { owner: string; repo: string } | null {
  if (!raw) return null
  const url = raw.trim()
  if (!url || url.includes('?') || url.includes('#') || /\s/.test(url)) return null
  const lower = url.toLowerCase()
  if (lower.startsWith('https://')) {
    const rest = url.slice('https://'.length)
    const slashIdx = rest.indexOf('/')
    if (slashIdx <= 0) return null
    const authority = rest.slice(0, slashIdx)
    const path = rest.slice(slashIdx + 1)
    const atIdx = authority.lastIndexOf('@')
    const host = (atIdx >= 0 ? authority.slice(atIdx + 1) : authority).toLowerCase()
    if (host !== 'github.com' && host !== 'github.com:443') return null
    return parseOwnerRepo(path)
  }
  if (url.startsWith('git@github.com:')) {
    return parseOwnerRepo(url.slice('git@github.com:'.length))
  }
  if (lower.startsWith('ssh://git@github.com/')) {
    return parseOwnerRepo(url.slice('ssh://git@github.com/'.length))
  }
  return null
}

export function normalizeRepoPath(raw: string): string {
  return raw
    .replace(/^\\\\\?\\/, '')
    .replace(/\\/g, '/')
    .replace(/\/+$/, '')
    .toLowerCase()
}

const originById = new Map<string, string | null>()
const originByPath = new Map<string, string | null>()

export function rememberProjectOrigin(
  projectId: string,
  path: string,
  originUrl: string | null | undefined
): void {
  const value = originUrl ?? null
  originById.set(projectId, value)
  const norm = normalizeRepoPath(path)
  if (norm) originByPath.set(norm, value)
}

export function lookupProjectOrigin(args: {
  repoId?: string
  repoPath: string
}): string | null | undefined {
  if (args.repoId && originById.has(args.repoId)) {
    return originById.get(args.repoId)
  }
  const norm = normalizeRepoPath(args.repoPath)
  if (norm && originByPath.has(norm)) {
    return originByPath.get(norm)
  }
  return undefined
}

export function clearProjectOriginCache(): void {
  originById.clear()
  originByPath.clear()
}
