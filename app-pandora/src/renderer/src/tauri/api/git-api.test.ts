import { beforeEach, describe, expect, it, vi } from 'vitest'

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

import { createTauriGitApi, subscribeCoreGitChanged } from './git-api'

describe('createTauriGitApi', () => {
  beforeEach(() => {
    mockState.coreCall.mockReset()
    mockState.listeners.clear()
  })

  it('maps core status entries for modified, staged, untracked, renamed, and conflicted files', async () => {
    const git = createTauriGitApi()
    mockState.coreCall.mockResolvedValueOnce({
      branch: 'main',
      head: 'abc1234',
      upstream: 'origin/main',
      ahead: 2,
      behind: 1,
      entries: [
        { path: 'unstaged.ts', index: '.', worktree: 'M', conflicted: false },
        { path: 'staged.ts', index: 'M', worktree: '.', conflicted: false },
        { path: 'both.ts', index: 'A', worktree: 'M', conflicted: false },
        { path: 'hello.txt', index: '.', worktree: '?', conflicted: false },
        { path: 'new-name.ts', oldPath: 'old-name.ts', index: 'R', worktree: '.', conflicted: false },
        { path: 'conflict.ts', index: 'U', worktree: 'U', conflicted: true }
      ]
    })

    const res = await git.status({ worktreePath: 'C:/repo' })

    expect(res.branch).toBe('main')
    expect(res.head).toBe('abc1234')
    expect(res.conflictOperation).toBe('unknown')
    expect(res.upstreamStatus).toEqual({
      hasUpstream: true,
      upstreamName: 'origin/main',
      ahead: 2,
      behind: 1
    })
    expect(res.entries).toEqual([
      { path: 'unstaged.ts', status: 'modified', area: 'unstaged' },
      { path: 'staged.ts', status: 'modified', area: 'staged' },
      { path: 'both.ts', status: 'added', area: 'staged' },
      { path: 'both.ts', status: 'modified', area: 'unstaged' },
      { path: 'hello.txt', status: 'untracked', area: 'untracked' },
      { path: 'new-name.ts', oldPath: 'old-name.ts', status: 'renamed', area: 'staged' },
      {
        path: 'conflict.ts',
        status: 'modified',
        area: 'unstaged',
        conflictKind: 'both_modified',
        conflictStatus: 'unresolved',
        conflictStatusSource: 'git'
      }
    ])
  })

  it('maps staged and unstaged diff results', async () => {
    const git = createTauriGitApi()
    mockState.coreCall
      .mockResolvedValueOnce({
        originalContent: 'old',
        modifiedContent: 'new',
        isBinary: false
      })
      .mockResolvedValueOnce({
        originalContent: '',
        modifiedContent: '',
        isBinary: true
      })

    const staged = await git.diff({
      worktreePath: 'C:/repo',
      filePath: 'a.ts',
      staged: true,
      oldPath: 'a-old.ts'
    })
    expect(staged).toEqual({
      kind: 'text',
      originalContent: 'old',
      modifiedContent: 'new',
      originalIsBinary: false,
      modifiedIsBinary: false
    })
    expect(mockState.coreCall).toHaveBeenNthCalledWith(1, 'git.diff', {
      worktreePath: 'C:/repo',
      filePath: 'a.ts',
      staged: true,
      oldPath: 'a-old.ts'
    })

    const unstaged = await git.diff({
      worktreePath: 'C:/repo',
      filePath: 'img.png',
      staged: false
    })
    expect(unstaged).toEqual({
      kind: 'binary',
      originalContent: '',
      modifiedContent: '',
      originalIsBinary: true,
      modifiedIsBinary: true
    })
  })

  it('forwards stage, unstage, discard, and commit calls', async () => {
    const git = createTauriGitApi()
    mockState.coreCall.mockResolvedValue({ sha: 'deadbeef' })

    await git.stage({ worktreePath: 'C:/repo', filePath: 'hello.txt' })
    await git.unstage({ worktreePath: 'C:/repo', filePath: 'hello.txt' })
    await git.discard({ worktreePath: 'C:/repo', filePath: 'hello.txt' })
    const outcome = await git.commit({ worktreePath: 'C:/repo', message: 'add hello' })

    expect(mockState.coreCall).toHaveBeenNthCalledWith(1, 'git.stage', {
      worktreePath: 'C:/repo',
      paths: ['hello.txt']
    })
    expect(mockState.coreCall).toHaveBeenNthCalledWith(2, 'git.unstage', {
      worktreePath: 'C:/repo',
      paths: ['hello.txt']
    })
    expect(mockState.coreCall).toHaveBeenNthCalledWith(3, 'git.discard', {
      worktreePath: 'C:/repo',
      paths: ['hello.txt']
    })
    expect(mockState.coreCall).toHaveBeenNthCalledWith(4, 'git.commit', {
      worktreePath: 'C:/repo',
      message: 'add hello'
    })
    expect(outcome).toEqual({ success: true })
  })

  it('maps branchCompare, upstreamStatus, and history', async () => {
    const git = createTauriGitApi()
    mockState.coreCall
      .mockResolvedValueOnce({
        baseRef: 'main',
        mergeBase: 'abc000',
        ahead: 1,
        behind: 0,
        files: [{ path: 'hello.txt', status: 'A', add: 1, del: 0 }]
      })
      .mockResolvedValueOnce({ upstream: null, ahead: 0, behind: 0 })
      .mockResolvedValueOnce([
        {
          sha: '1234567890abcdef',
          parents: ['0000000'],
          author: 'Dev',
          email: 'dev@example.com',
          timestamp: 1700000000,
          subject: 'init'
        }
      ])

    const cmp = await git.branchCompare({ worktreePath: 'C:/repo', baseRef: 'main' })
    expect(cmp.summary.status).toBe('ready')
    expect(cmp.summary.changedFiles).toBe(1)
    expect(cmp.entries).toEqual([{ path: 'hello.txt', status: 'added', added: 1, removed: 0 }])

    const upstream = await git.upstreamStatus({ worktreePath: 'C:/repo' })
    expect(upstream).toEqual({ hasUpstream: false, ahead: 0, behind: 0 })

    const hist = await git.history({ worktreePath: 'C:/repo', limit: 10 })
    expect(hist.items[0]).toMatchObject({
      id: '1234567890abcdef',
      displayId: '1234567',
      timestamp: 1700000000 * 1000,
      subject: 'init'
    })
  })

  it('does not call core when generateCommitMessage is invoked', async () => {
    const git = createTauriGitApi()
    const res = await git.generateCommitMessage({ worktreePath: 'C:/repo' })

    expect(res.success).toBe(false)
    expect(mockState.coreCall).not.toHaveBeenCalled()
  })

  it('forwards git_changed events with worktreePath and stops after unsubscribe', () => {
    const received: string[] = []
    const unsub = subscribeCoreGitChanged((worktreePath) => received.push(worktreePath))

    mockState.emit('git_changed', { worktreePath: 'C:/repo/.wt/wt-1' })
    mockState.emit('git_changed', { worktreePath: '   ' })
    mockState.emit('git_changed', {})
    expect(received).toEqual(['C:/repo/.wt/wt-1'])

    unsub()
    mockState.emit('git_changed', { worktreePath: 'C:/repo/.wt/wt-2' })
    expect(received).toEqual(['C:/repo/.wt/wt-1'])
  })
})
