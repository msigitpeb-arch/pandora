import { beforeEach, describe, expect, it, vi } from 'vitest'

const mockState = vi.hoisted(() => ({
  tauri: true,
  coreCall: vi.fn()
}))

vi.mock('../core/core-client', () => ({
  isTauriRuntime: () => mockState.tauri,
  coreCall: (...args: unknown[]) => mockState.coreCall(...args),
  onCoreEvent: () => () => {}
}))

import { clearMetaStoreCache } from '../core/meta-store'
import { createTauriProjectGroupsApi } from './project-groups-api'

describe('project-groups-api', () => {
  beforeEach(() => {
    mockState.tauri = true
    mockState.coreCall.mockReset()
    clearMetaStoreCache()
  })

  it('supports create, list, update, updateMany, delete, and moveProject', async () => {
    let stored = '[]'
    mockState.coreCall.mockImplementation(async (method: string, params: Record<string, unknown>) => {
      if (method === 'setting.get') return { value: stored }
      if (method === 'setting.set') {
        stored = String(params.value)
        return { ok: true }
      }
      return null
    })

    const updateRepo = vi.fn(async ({ repoId, updates }) => ({
      id: repoId,
      path: 'D:/repo',
      displayName: 'repo',
      badgeColor: '#3b82f6',
      addedAt: 0,
      projectGroupId: updates.projectGroupId ?? null
    }))
    const api = createTauriProjectGroupsApi(updateRepo)

    const g1 = await api.create({ name: 'Backend' })
    const g2 = await api.create({ name: 'Frontend' })
    expect((await api.list()).map((g) => g.name)).toEqual(['Backend', 'Frontend'])

    const updated = await api.update({ groupId: g1.id, updates: { isCollapsed: true } })
    expect(updated?.isCollapsed).toBe(true)

    await api.updateMany({
      mutations: [{ groupId: g2.id, updates: { name: 'Web UI' } }]
    })
    expect((await api.list()).find((g) => g.id === g2.id)?.name).toBe('Web UI')

    const moved = await api.moveProject({ projectId: '1', groupId: g1.id, order: 2 })
    expect(moved?.projectGroupId).toBe(g1.id)
    expect(updateRepo).toHaveBeenCalledWith({
      repoId: '1',
      updates: { projectGroupId: g1.id, projectGroupOrder: 2 }
    })

    expect(await api.delete({ groupId: g1.id })).toBe(true)
    expect((await api.list()).map((g) => g.id)).toEqual([g2.id])
  })

  it('returns empty/null/false in non-Tauri mode', async () => {
    mockState.tauri = false
    const api = createTauriProjectGroupsApi(vi.fn())

    expect(await api.list()).toEqual([])
    expect(await api.update({ groupId: 'x', updates: { name: 'y' } })).toBeNull()
    expect(await api.delete({ groupId: 'x' })).toBe(false)
    expect(await api.moveProject({ projectId: '1', groupId: 'x' })).toBeNull()
  })
})
