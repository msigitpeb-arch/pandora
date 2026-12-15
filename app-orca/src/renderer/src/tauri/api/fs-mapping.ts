import type { SearchFileResult, SearchMatch, SearchResult } from '../../../../shared/file-search/code-search-types'
import type { FsChangeEvent, FsChangedPayload } from '../../../../shared/file-watch/filesystem-change-event'
import type { PathExistenceResult } from '../../../../shared/file-access/path-existence-batch'
import type { PathStat } from '../../../../shared/file-access/path-stat'

export interface CoreDirEntry {
  name: string
  isDirectory: boolean
  isSymlink: boolean
}

export interface CoreReadFileResult {
  content: string
  isBinary: boolean
  tooLarge: boolean
  size: number
  mtimeMs: number
}

export interface CoreStatResult {
  size: number
  isDirectory: boolean
  isFile: boolean
  isSymlink: boolean
  mtimeMs: number
}

export interface CoreWriteFileResult {
  mtimeMs: number
  size: number
}

export interface CoreSearchMatch {
  path: string
  line: number
  column: number
  text: string
}

export interface CoreSearchResult {
  matches: CoreSearchMatch[]
  truncated: boolean
}

export interface CoreFsChangedEvent {
  rootPath?: string
  paths?: string[]
}

export function normalizeFsPathKey(filePath: string): string {
  return filePath.replace(/^\\\\\?\\/, '').replace(/\\/g, '/')
}

export function joinFsPath(rootPath: string, relPath: string): string {
  if (!relPath) return rootPath
  if (/^[a-zA-Z]:[\\/]/.test(relPath) || relPath.startsWith('/')) {
    return relPath
  }
  const useBackslash = rootPath.includes('\\') && !rootPath.includes('/')
  const sep = useBackslash ? '\\' : '/'
  const trimmedRoot = rootPath.replace(/[\\/]+$/, '')
  const normalizedRel = useBackslash ? relPath.replace(/\//g, '\\') : relPath.replace(/\\/g, '/')
  return `${trimmedRoot}${sep}${normalizedRel.replace(/^[\\/]+/, '')}`
}

export function mapCoreStat(stat: CoreStatResult): PathStat {
  return {
    size: stat.size,
    isDirectory: stat.isDirectory,
    mtime: stat.mtimeMs
  }
}

export function mapCoreExistsResults(results: boolean[]): PathExistenceResult[] {
  return results.map((exists) => ({ exists }))
}

function buildSearchMatch(match: CoreSearchMatch, queryLength: number): SearchMatch {
  return {
    line: match.line,
    column: match.column,
    matchLength: Math.max(1, queryLength),
    lineContent: match.text
  }
}

export function mapCoreSearchResult(
  rootPath: string,
  query: string,
  result: CoreSearchResult
): SearchResult {
  const byPath = new Map<string, SearchFileResult>()
  for (const raw of result.matches) {
    const relativePath = normalizeFsPathKey(raw.path)
    let fileResult = byPath.get(relativePath)
    if (!fileResult) {
      fileResult = {
        filePath: joinFsPath(rootPath, relativePath),
        relativePath,
        matches: [],
        matchCount: 0
      }
      byPath.set(relativePath, fileResult)
    }
    fileResult.matches.push(buildSearchMatch(raw, query.length))
    fileResult.matchCount = fileResult.matches.length
  }
  const files = [...byPath.values()]
  return {
    files,
    totalMatches: result.matches.length,
    truncated: result.truncated
  }
}

export function mapCoreFsChanged(event: CoreFsChangedEvent): FsChangedPayload | null {
  const worktreePath = event.rootPath?.trim()
  if (!worktreePath) return null
  const rawPaths = Array.isArray(event.paths) ? event.paths : []
  const events: FsChangeEvent[] = rawPaths
    .filter((p): p is string => typeof p === 'string' && p.length > 0)
    .map((relPath) => ({
      kind: 'update',
      absolutePath: joinFsPath(worktreePath, relPath)
    }))
  return {
    worktreePath,
    events
  }
}
