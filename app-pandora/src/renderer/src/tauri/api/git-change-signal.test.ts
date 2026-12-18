import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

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
    },
    onCoreEvent: vi.fn((topic: string, cb: EventHandler) => {
      let set = listeners.get(topic)
      if (!set) {
        set = new Set()
        listeners.set(topic, set)
      }
      set.add(cb)
      return () => {
        listeners.get(topic)?.delete(cb)
      }
    })
  }
})

vi.mock('../core/core-client', () => ({
  isTauriRuntime: () => true,
  coreCall: (...args: unknown[]) => mockState.coreCall(...args),
  onCoreEvent: (topic: string, cb: EventHandler) => mockState.onCoreEvent(topic, cb)
}))

import { createGitStatusRefreshScheduler } from '../../components/right-sidebar/source-control/sync/git-status-refresh-scheduler'
import { clearMetaStoreCache } from '../core/meta-store'
import {
  GIT_CHANGE_DEBOUNCE_MS,
  GIT_WORKTREE_FS_CHANGE_DEBOUNCE_MS,
  clearWorktreeRepoPathCache,
  resolveGitFsChangeDebounceMs
} from './git-change-signal'
import { createTauriWorktreesApi } from './worktrees-api'

function setupRegisteredWorktreeCalls(): void {
  mockState.coreCall.mockImplementation(async (method: string) => {
    if (method === 'project.list') {
      return [{ id: 1, path: 'D:/repo', name: 'repo', created_at: 1700000000, branch: 'main' }]
    }
    if (method === 'orch.list') {
      return [{ id: 10, project_id: 1, worktree_path: 'D:/repo/.wt/live-wt-1', created_at: 1 }]
    }
    if (method === 'project.discovered_worktrees') {
      return { groups: [] }
    }
    if (method === 'setting.get') {
      return { value: '{}' }
    }
    return null
  })
}

describe('git-change-signal & onGitStatusMetadataChanged', () => {
  beforeEach(() => {
    mockState.coreCall.mockReset()
    mockState.listeners.clear()
    mockState.onCoreEvent.mockClear()
    clearMetaStoreCache()
    clearWorktreeRepoPathCache()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('classifies working files, git metadata, and noisy .git internals', () => {
    expect(resolveGitFsChangeDebounceMs({ rootPath: 'D:/wt', paths: ['hello.txt'] })).toBe(
      GIT_WORKTREE_FS_CHANGE_DEBOUNCE_MS
    )
    expect(resolveGitFsChangeDebounceMs({ rootPath: 'D:/wt', paths: ['.gitignore'] })).toBe(
      GIT_WORKTREE_FS_CHANGE_DEBOUNCE_MS
    )
    expect(resolveGitFsChangeDebounceMs({ rootPath: 'D:/wt', paths: ['.git/index'] })).toBe(
      GIT_CHANGE_DEBOUNCE_MS
    )
    expect(
      resolveGitFsChangeDebounceMs({ rootPath: 'D:/wt', paths: ['.git/objects/ab/cdef'] })
    ).toBeNull()
    expect(
      resolveGitFsChangeDebounceMs({ rootPath: 'D:/wt', paths: ['D:\\wt\\.git\\logs\\HEAD'] })
    ).toBeNull()
  })

  it('debounces working file fs_changed and emits onGitStatusMetadataChanged once per worktree', async () => {
    vi.useFakeTimers()
    setupRegisteredWorktreeCalls()

    const api = createTauriWorktreesApi()
    const received: Array<{ repoId: string; worktreePaths?: string[] }> = []
    const unsub = api.onGitStatusMetadataChanged((event) => {
      received.push(event)
    })

    const wtPath = 'D:\\repo\\.wt\\live-wt-1'
    mockState.emit('fs_changed', { rootPath: wtPath, paths: [`${wtPath}\\hello.txt`] })
    await vi.advanceTimersByTimeAsync(150)
    mockState.emit('fs_changed', { rootPath: wtPath, paths: ['hello.txt', 'other.ts'] })

    await vi.advanceTimersByTimeAsync(GIT_WORKTREE_FS_CHANGE_DEBOUNCE_MS - 1)
    expect(received).toEqual([])

    await vi.advanceTimersByTimeAsync(1)
    expect(received).toEqual([{ repoId: '1', worktreePaths: [wtPath] }])
    unsub()
  })

  it('ignores fs_changed inside .git/objects and .git/logs and unregistered roots', async () => {
    vi.useFakeTimers()
    setupRegisteredWorktreeCalls()

    const api = createTauriWorktreesApi()
    const received: Array<{ repoId: string; worktreePaths?: string[] }> = []
    const unsub = api.onGitStatusMetadataChanged((event) => {
      received.push(event)
    })

    mockState.emit('fs_changed', {
      rootPath: 'D:\\repo\\.wt\\live-wt-1',
      paths: ['.git/objects/12/3456', '.git/logs/HEAD', '.git/logs/refs/heads/main']
    })
    mockState.emit('fs_changed', {
      rootPath: 'D:\\outside\\unregistered',
      paths: ['hello.txt']
    })
    await vi.advanceTimersByTimeAsync(GIT_WORKTREE_FS_CHANGE_DEBOUNCE_MS + 50)
    expect(received).toEqual([])
    unsub()
  })

  it('coalesces git_changed and .git metadata fs_changed and stops after unsubscribe', async () => {
    vi.useFakeTimers()
    setupRegisteredWorktreeCalls()

    const api = createTauriWorktreesApi()
    const received: Array<{ repoId: string; worktreePaths?: string[] }> = []
    const unsub = api.onGitStatusMetadataChanged((event) => {
      received.push(event)
    })

    mockState.emit('git_changed', { worktreePath: 'D:\\repo\\.wt\\live-wt-1' })
    mockState.emit('fs_changed', {
      rootPath: 'D:\\repo\\.wt\\live-wt-1',
      paths: ['.git/HEAD', '.git/index']
    })
    await vi.advanceTimersByTimeAsync(GIT_CHANGE_DEBOUNCE_MS - 1)
    expect(received).toEqual([])

    await vi.advanceTimersByTimeAsync(1)
    expect(received).toEqual([{ repoId: '1', worktreePaths: ['D:\\repo\\.wt\\live-wt-1'] }])

    mockState.emit('fs_changed', { rootPath: 'D:/repo', paths: ['.git/refs/heads/main'] })
    await vi.advanceTimersByTimeAsync(GIT_CHANGE_DEBOUNCE_MS)
    expect(received).toEqual([
      { repoId: '1', worktreePaths: ['D:\\repo\\.wt\\live-wt-1'] },
      { repoId: '1', worktreePaths: ['D:/repo'] }
    ])

    unsub()
    mockState.emit('fs_changed', { rootPath: 'D:/repo', paths: ['hello.txt'] })
    await vi.advanceTimersByTimeAsync(GIT_WORKTREE_FS_CHANGE_DEBOUNCE_MS)
    expect(received).toHaveLength(2)
  })

  it('allows metadata signals to bypass unfocused min-gap throttling in the refresh scheduler', async () => {
    vi.useFakeTimers()
    let runs = 0
    const scheduler = createGitStatusRefreshScheduler(
      async () => {
        runs += 1
      },
      {
        safetyIntervalMs: 60_000,
        activityDebounceMs: 125,
        activityMinGapMs: 3_000,
        slowTaskBackoff: { idleMultiplier: 1, changeSignalMultiplier: 1, maxIntervalMs: 300_000 },
        cadenceScale: () => 4,
        activityCadenceScale: () => 20
      }
    )

    scheduler.refreshNow()
    await vi.advanceTimersByTimeAsync(0)
    expect(runs).toBe(1)

    scheduler.signal()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(runs).toBe(1)

    scheduler.refreshNow({ bypassMinGap: true })
    await vi.advanceTimersByTimeAsync(0)
    expect(runs).toBe(2)

    scheduler.dispose()
  })
})