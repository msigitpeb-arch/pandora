import { beforeEach, describe, expect, it, vi } from 'vitest'

type EventHandler = (data: Record<string, unknown>) => void

const mockState = vi.hoisted(() => {
  const listeners = new Map<string, Set<EventHandler>>()
  return {
    tauri: true,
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
  isTauriRuntime: () => mockState.tauri,
  coreCall: (...args: unknown[]) => mockState.coreCall(...args),
  onCoreEvent: (topic: string, cb: EventHandler) => mockState.onCoreEvent(topic, cb)
}))

import { clearMetaStoreCache } from '../core/meta-store'
import { clearWorktreeRepoPathCache } from './git-change-signal'
import { createTauriWorktreesApi } from './worktrees-api'

describe('worktrees-api', () => {
  beforeEach(() => {
    mockState.tauri = true
    mockState.coreCall.mockReset()
    mockState.listeners.clear()
    mockState.onCoreEvent.mockClear()
    clearMetaStoreCache()
    clearWorktreeRepoPathCache()
  })

  it('combines main checkout, orch, and discovered worktrees with persisted meta', async () => {
    const worktreeMeta = {
      '1::D:/repo/.wt/feat': {
        isPinned: true,
        isUnread: true,
        comment: 'review me',
        workspaceStatus: 'in_progress'
      }
    }

    mockState.coreCall.mockImplementation(async (method: string) => {
      if (method === 'project.list') {
        return [{ id: 1, path: 'D:/repo', name: 'repo', created_at: 1700000000, branch: 'main' }]
      }
      if (method === 'orch.list') {
        return [
          {
            id: 10,
            project_id: 1,
            worktree_path: 'D:/repo/.wt/feat',
            branch: 'feat/login',
            title: 'Feat Login',
            created_at: 1700000100
          }
        ]
      }
      if (method === 'project.discovered_worktrees') {
        return {
          groups: [
            {
              root: 'D:/repo/.wt',
              worktrees: [
                { path: 'D:/repo/.wt/feat', branch: 'feat/login' },
                { path: 'D:/repo/.wt/ext', branch: 'ext-branch' }
              ]
            }
          ]
        }
      }
      if (method === 'setting.get') {
        return { value: JSON.stringify(worktreeMeta) }
      }
      return null
    })

    const api = createTauriWorktreesApi()
    const res = await api.listDetected({ repoId: '1' })

    expect(res.worktrees).toHaveLength(3)
    expect(res.worktrees[0]).toMatchObject({
      id: '1::D:/repo',
      isMainWorktree: true,
      ownership: 'orca-managed',
      branch: 'refs/heads/main'
    })
    expect(res.worktrees[1]).toMatchObject({
      id: '1::D:/repo/.wt/feat',
      isMainWorktree: false,
      ownership: 'orca-managed',
      branch: 'refs/heads/feat/login',
      isPinned: true,
      isUnread: true,
      comment: 'review me',
      workspaceStatus: 'in_progress'
    })
    expect(res.worktrees[2]).toMatchObject({
      id: '1::D:/repo/.wt/ext',
      isMainWorktree: false,
      ownership: 'external',
      branch: 'refs/heads/ext-branch'
    })
  })

  it('returns only main folder worktree and skips git discovery for folder projects', async () => {
    mockState.coreCall.mockImplementation(async (method: string) => {
      if (method === 'project.list') {
        return [
          {
            id: 2,
            path: 'D:/plain-folder',
            name: 'plain-folder',
            created_at: 1700000000,
            kind: 'folder',
            branch: ''
          }
        ]
      }
      if (method === 'setting.get') return { value: '{}' }
      throw new Error(`Unexpected coreCall: ${method}`)
    })

    const api = createTauriWorktreesApi()
    const res = await api.listDetected({ repoId: '2' })

    expect(res.repoKind).toBe('folder')
    expect(res.worktrees).toHaveLength(1)
    expect(res.worktrees[0]).toMatchObject({
      id: '2::D:/plain-folder',
      path: 'D:/plain-folder',
      isMainWorktree: true,
      branch: '',
      ownership: 'orca-managed'
    })
    const calledMethods = mockState.coreCall.mock.calls.map((c) => c[0])
    expect(calledMethods).not.toContain('orch.list')
    expect(calledMethods).not.toContain('project.discovered_worktrees')
  })

  it('creates worktree via orch.create without agent', async () => {
    mockState.coreCall.mockImplementation(async (method: string) => {
      if (method === 'orch.create') {
        return {
          id: 22,
          project_id: 1,
          worktree_path: 'D:/repo/.wt/my-feature',
          branch: 'my-feature',
          created_at: 1700000200
        }
      }
      if (method === 'setting.get') return { value: null }
      return { ok: true }
    })

    const api = createTauriWorktreesApi()
    const created = await api.create({
      repoId: '1',
      name: 'My Feature!',
      baseBranch: 'main'
    })

    expect(mockState.coreCall).toHaveBeenCalledWith('orch.create', {
      project_id: 1,
      name: 'My Feature!',
      branch: 'My-Feature',
      base: 'main',
      start: false
    })
    const orchCallArgs = mockState.coreCall.mock.calls.find((c) => c[0] === 'orch.create')?.[1]
    expect(orchCallArgs).not.toHaveProperty('agent')
    expect(created.worktree.id).toBe('1::D:/repo/.wt/my-feature')
    expect(created.worktree.branch).toBe('refs/heads/my-feature')
  })

  it('removes Pandora-managed worktree and refuses external worktree', async () => {
    mockState.coreCall.mockImplementation(async (method: string) => {
      if (method === 'orch.list') {
        return [{ id: 10, project_id: 1, worktree_path: 'D:/repo/.wt/owned', created_at: 1 }]
      }
      if (method === 'setting.get') return { value: '{}' }
      return { ok: true }
    })

    const api = createTauriWorktreesApi()
    const okRes = await api.remove({ worktreeId: '1::D:/repo/.wt/owned', force: true })
    expect(okRes).toEqual({ branchDeleted: false, branchDeleteOutcome: 'skipped' })
    expect(mockState.coreCall).toHaveBeenCalledWith('orch.remove', { id: 10, force: true })

    const refusedRes = await api.remove({ worktreeId: '1::D:/repo/.wt/external' })
    expect('refused' in refusedRes).toBe(true)
  })

  it('stops panes whose cwd is inside the worktree before calling orch.remove', async () => {
    const callOrder: string[] = []
    mockState.coreCall.mockImplementation(async (method: string, params: Record<string, unknown>) => {
      if (method === 'orch.list') {
        return [{ id: 10, project_id: 1, worktree_path: 'D:/repo/.wt/owned', created_at: 1 }]
      }
      if (method === 'pane.list') {
        return [
          { id: 1, cwd: 'D:\\repo\\.wt\\owned' },
          { id: 2, cwd: 'D:/repo/.wt/owned/subdir' },
          { id: 3, cwd: 'D:/repo/.wt/owned-other' },
          { id: 4, cwd: 'D:/other' }
        ]
      }
      if (method === 'pane.remove') {
        callOrder.push(`pane.remove:${String(params.id)}`)
        return { ok: true }
      }
      if (method === 'orch.remove') {
        callOrder.push(`orch.remove:${String(params.id)}`)
        return { ok: true }
      }
      if (method === 'setting.get') return { value: '{}' }
      return { ok: true }
    })

    const api = createTauriWorktreesApi()
    const res = await api.remove({ worktreeId: '1::D:/repo/.wt/owned', force: false })
    expect(res).toEqual({ branchDeleted: false, branchDeleteOutcome: 'skipped' })
    expect(callOrder).toEqual(['pane.remove:1', 'pane.remove:2', 'orch.remove:10'])
  })

  it('persists updateMeta and reads it back in listDetected', async () => {
    let savedSetting = '{}'
    mockState.coreCall.mockImplementation(async (method: string, params: Record<string, unknown>) => {
      if (method === 'setting.get') return { value: savedSetting }
      if (method === 'setting.set') {
        savedSetting = String(params.value)
        return { ok: true }
      }
      if (method === 'project.list') {
        return [{ id: 1, path: 'D:/repo', name: 'repo', created_at: 1700000000, branch: 'main' }]
      }
      if (method === 'orch.list') return []
      if (method === 'project.discovered_worktrees') return { groups: [] }
      return null
    })

    const api = createTauriWorktreesApi()
    const updated = await api.updateMeta({
      worktreeId: '1::D:/repo',
      updates: { isPinned: true, comment: 'main note' }
    })
    expect(updated?.isPinned).toBe(true)
    expect(updated?.comment).toBe('main note')

    clearMetaStoreCache()
    const listed = await api.listDetected({ repoId: '1' })
    expect(listed.worktrees[0].isPinned).toBe(true)
    expect(listed.worktrees[0].comment).toBe('main note')
  })

  it('returns empty results in non-Tauri mode', async () => {
    mockState.tauri = false
    const api = createTauriWorktreesApi()

    const listed = await api.listDetected({ repoId: '1' })
    expect(listed.worktrees).toEqual([])
    expect(await api.updateMeta({ worktreeId: '1::x', updates: { isPinned: true } })).toBeNull()
    expect(await api.remove({ worktreeId: '1::x' })).toEqual({})
    expect(mockState.coreCall).not.toHaveBeenCalled()
  })

  it('returns typed fallback shapes for unsupported worktree methods', async () => {
    const api = createTauriWorktreesApi()

    expect(await api.listRetiredNames({ repoId: '1' })).toEqual({
      exhaustedTiers: 0,
      names: []
    })
    expect(await api.getBranchAutoRenameRetryAvailability({ worktreeId: '1::x' })).toEqual({
      available: false,
      runningAttemptId: null
    })
    expect(await api.retryBranchAutoRename({ worktreeId: '1::x' })).toEqual({
      attemptId: null,
      outcome: { kind: 'ineligible', reason: 'unavailable' },
      finishedAt: 0
    })
    expect(await api.dismissBranchAutoRename({ worktreeId: '1::x' })).toEqual({
      dismissed: false
    })
    expect(await api.sleep({ targets: [] })).toEqual([])
    expect(await api.resumeSleptPane({ worktreeId: '1::x', tabId: 't1', leafId: 'l1' })).toBe(false)
    expect(await api.forgetLocal({ worktreeId: '1::x' })).toEqual({})
    expect(
      await api.forceDeletePreservedBranch({
        worktreeId: '1::x',
        branchName: 'b',
        expectedHead: '0'
      })
    ).toEqual({ deleted: true })
  })
})
