import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { FsChangedPayload } from '../../../../shared/file-watch/filesystem-change-event'

type EventHandler = (data: Record<string, unknown>) => void

const mockState = vi.hoisted(() => {
  const listeners = new Map<string, Set<EventHandler>>()
  return {
    coreCall: vi.fn(),
    listeners,
    emit(topic: string, data: Record<string, unknown>): void {
      for (const cb of listeners.get(topic) ?? []) {
        cb(data)
      }
    }
  }
})

vi.mock('../core/core-client', () => ({
  isTauriRuntime: () => true,
  coreCall: (method: string, params?: Record<string, unknown>) => mockState.coreCall(method, params),
  onCoreEvent: (topic: string, cb: EventHandler) => {
    let set = mockState.listeners.get(topic)
    if (!set) {
      set = new Set()
      mockState.listeners.set(topic, set)
    }
    set.add(cb)
    return () => {
      mockState.listeners.get(topic)?.delete(cb)
    }
  }
}))

import { createTauriFsApi, subscribeCoreGitFsChanged } from './fs-api'
import { GIT_CHANGE_DEBOUNCE_MS, GIT_WORKTREE_FS_CHANGE_DEBOUNCE_MS } from './git-change-signal'

describe('createTauriFsApi', () => {
  beforeEach(() => {
    mockState.coreCall.mockReset()
    mockState.listeners.clear()
  })

  it('readFile caches mtime and writeFile forwards expectedMtimeMs for diskPrecondition', async () => {
    const fs = createTauriFsApi()
    mockState.coreCall.mockResolvedValueOnce({
      content: 'hello',
      isBinary: false,
      tooLarge: false,
      size: 5,
      mtimeMs: 123456
    })

    const readRes = await fs.readFile({ filePath: 'C:/repo/hello.txt' })
    expect(readRes.content).toBe('hello')
    expect(readRes.isBinary).toBe(false)
    expect(readRes.size).toBe(5)
    expect(typeof readRes.fileIdentity).toBe('string')

    mockState.coreCall.mockResolvedValueOnce({ mtimeMs: 123999, size: 11 })
    const writeRes = await fs.writeFile({
      filePath: 'C:/repo/hello.txt',
      content: 'hello world',
      diskPrecondition: { expectedSignature: readRes.fileIdentity! }
    })

    expect(writeRes).toEqual({ ok: true })
    expect(mockState.coreCall).toHaveBeenNthCalledWith(2, 'fs.write_file', {
      filePath: 'C:/repo/hello.txt',
      content: 'hello world',
      expectedMtimeMs: 123456
    })
  })

  it('writeFile returns diskConflict changed when core reports mtime conflict', async () => {
    const fs = createTauriFsApi()
    mockState.coreCall.mockResolvedValueOnce({
      content: 'v1',
      isBinary: false,
      tooLarge: false,
      size: 2,
      mtimeMs: 500
    })
    const readRes = await fs.readFile({ filePath: 'C:/repo/a.txt' })

    mockState.coreCall.mockRejectedValueOnce(new Error('file changed on disk'))
    const writeRes = await fs.writeFile({
      filePath: 'C:/repo/a.txt',
      content: 'v2',
      diskPrecondition: { expectedSignature: readRes.fileIdentity! }
    })
    expect(writeRes).toEqual({ ok: false, diskConflict: 'changed' })
  })

  it('listFiles maps nameFilter and searchQuery to core query', async () => {
    const fs = createTauriFsApi()
    mockState.coreCall.mockResolvedValue(['src/index.ts'])

    const files = await fs.listFiles({
      rootPath: 'C:/repo',
      nameFilter: 'index',
      maxResults: 50,
      includeIgnored: false
    })

    expect(files).toEqual(['src/index.ts'])
    expect(mockState.coreCall).toHaveBeenCalledWith('fs.list_files', {
      rootPath: 'C:/repo',
      query: 'index',
      maxResults: 50,
      includeIgnored: false
    })
  })

  it('search maps core matches to Orca SearchResult', async () => {
    const fs = createTauriFsApi()
    mockState.coreCall.mockResolvedValueOnce({
      matches: [
        { path: 'src/a.ts', line: 3, column: 7, text: 'const hello = 1' },
        { path: 'src/a.ts', line: 9, column: 1, text: 'hello()' }
      ],
      truncated: true
    })

    const result = await fs.search({
      rootPath: 'C:\\repo',
      query: 'hello',
      caseSensitive: true,
      useRegex: false,
      maxResults: 100
    })

    expect(mockState.coreCall).toHaveBeenCalledWith('fs.search', {
      rootPath: 'C:\\repo',
      query: 'hello',
      isRegex: false,
      caseSensitive: true,
      maxResults: 100
    })
    expect(result).toEqual({
      files: [
        {
          filePath: 'C:\\repo\\src\\a.ts',
          relativePath: 'src/a.ts',
          matchCount: 2,
          matches: [
            { line: 3, column: 7, matchLength: 5, lineContent: 'const hello = 1' },
            { line: 9, column: 1, matchLength: 5, lineContent: 'hello()' }
          ]
        }
      ],
      totalMatches: 2,
      truncated: true
    })
  })

  it('onFsChanged maps core fs_changed event to FsChangedPayload', () => {
    const fs = createTauriFsApi()
    const received: FsChangedPayload[] = []
    const unsub = fs.onFsChanged((payload) => received.push(payload))

    mockState.emit('fs_changed', {
      rootPath: 'C:\\repo',
      paths: ['hello.txt', 'src/main.ts']
    })

    expect(received).toEqual([
      {
        worktreePath: 'C:\\repo',
        events: [
          { kind: 'update', absolutePath: 'C:\\repo\\hello.txt' },
          { kind: 'update', absolutePath: 'C:\\repo\\src\\main.ts' }
        ]
      }
    ])

    unsub()
    mockState.emit('fs_changed', { rootPath: 'C:\\repo', paths: ['later.txt'] })
    expect(received).toHaveLength(1)
  })

  it('subscribeCoreGitFsChanged forwards working files and git metadata while ignoring .git/objects and .git/logs', () => {
    const received: Array<{ worktreePath: string; debounceMs: number }> = []
    const unsub = subscribeCoreGitFsChanged((worktreePath, debounceMs) =>
      received.push({ worktreePath, debounceMs })
    )

    mockState.emit('fs_changed', { rootPath: 'C:\\repo', paths: ['hello.txt', 'src/main.ts'] })
    mockState.emit('fs_changed', { rootPath: 'C:\\repo', paths: ['.git/objects/ab/cdef1234'] })
    mockState.emit('fs_changed', { rootPath: 'C:\\repo', paths: ['.git/logs/HEAD'] })
    mockState.emit('fs_changed', { rootPath: 'C:\\repo', paths: ['.git/index'] })
    mockState.emit('fs_changed', { rootPath: 'C:\\repo', paths: ['.git/HEAD'] })
    mockState.emit('fs_changed', { rootPath: 'C:\\repo', paths: ['.git/refs/heads/main'] })

    expect(received).toEqual([
      { worktreePath: 'C:\\repo', debounceMs: GIT_WORKTREE_FS_CHANGE_DEBOUNCE_MS },
      { worktreePath: 'C:\\repo', debounceMs: GIT_CHANGE_DEBOUNCE_MS },
      { worktreePath: 'C:\\repo', debounceMs: GIT_CHANGE_DEBOUNCE_MS },
      { worktreePath: 'C:\\repo', debounceMs: GIT_CHANGE_DEBOUNCE_MS }
    ])

    unsub()
    mockState.emit('fs_changed', { rootPath: 'C:\\repo', paths: ['.git/index'] })
    expect(received).toHaveLength(4)
  })
})
