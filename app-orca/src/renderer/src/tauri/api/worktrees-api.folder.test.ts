import { beforeEach, describe, expect, it, vi } from 'vitest'

type EventHandler = (data: Record<string, unknown>) => void

const mockState = vi.hoisted(() => {
  const listeners = new Map<string, Set<EventHandler>>()
  return {
    tauri: true,
    coreCall: vi.fn(),
    listeners,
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

describe('worktrees-api (folder projects)', () => {
  beforeEach(() => {
    mockState.tauri = true
    mockState.coreCall.mockReset()
    mockState.listeners.clear()
    mockState.onCoreEvent.mockClear()
    clearMetaStoreCache()
    clearWorktreeRepoPathCache()
  })

  it('returns folder roots from orch.list and skips git discovery for folder projects', async () => {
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
      if (method === 'orch.list') return []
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
    expect(calledMethods).toContain('orch.list')
    expect(calledMethods).not.toContain('project.discovered_worktrees')
  })

  it('lists multiple folder roots with distinct ids and excludes child orchestrators', async () => {
    mockState.coreCall.mockImplementation(async (method: string) => {
      if (method === 'project.list') {
        return [
          {
            id: 2,
            path: 'D:/plain-folder',
            name: 'logo',
            created_at: 1700000000,
            kind: 'folder',
            branch: ''
          }
        ]
      }
      if (method === 'orch.list') {
        return [
          {
            id: 10,
            project_id: 2,
            worktree_path: 'D:/plain-folder',
            title: 'logo',
            parent_id: null,
            created_at: 1700000010
          },
          {
            id: 11,
            project_id: 2,
            worktree_path: 'D:/plain-folder',
            title: 'child-chat',
            parent_id: 10,
            created_at: 1700000020
          },
          {
            id: 12,
            project_id: 2,
            worktree_path: 'D:/plain-folder',
            title: 'retensi',
            parent_id: null,
            created_at: 1700000030
          }
        ]
      }
      if (method === 'setting.get') return { value: '{}' }
      return null
    })

    const api = createTauriWorktreesApi()
    const res = await api.listDetected({ repoId: '2' })

    expect(res.worktrees).toHaveLength(2)
    expect(res.worktrees[0]).toMatchObject({
      id: '2::D:/plain-folder',
      path: 'D:/plain-folder',
      displayName: 'logo'
    })
    expect(res.worktrees[1]).toMatchObject({
      id: '2::D:/plain-folder#orch-12',
      path: 'D:/plain-folder',
      displayName: 'retensi'
    })
  })

  it('creates two folder worktrees with distinct ids and removes the targeted root', async () => {
    const roots: Array<Record<string, unknown>> = []
    mockState.coreCall.mockImplementation(async (method: string, params: Record<string, unknown>) => {
      if (method === 'orch.create') {
        const id = roots.length === 0 ? 10 : 12
        const created = {
          id,
          project_id: 2,
          worktree_path: 'D:/plain-folder',
          title: params.name,
          parent_id: null,
          created_at: 1700000000 + id
        }
        roots.push(created)
        return created
      }
      if (method === 'orch.list') return [...roots]
      if (method === 'pane.list') return []
      if (method === 'setting.get') return { value: '{}' }
      return { ok: true }
    })

    const api = createTauriWorktreesApi()
    const first = await api.create({ repoId: '2', name: 'logo' })
    const second = await api.create({ repoId: '2', name: 'retensi' })
    expect(first.worktree.id).toBe('2::D:/plain-folder')
    expect(second.worktree.id).toBe('2::D:/plain-folder#orch-12')

    await api.remove({ worktreeId: second.worktree.id, force: true })
    expect(mockState.coreCall).toHaveBeenCalledWith('orch.remove', { id: 12, force: true })
  })
})
