import { beforeEach, describe, expect, it, vi } from 'vitest'

const mockState = vi.hoisted(() => ({
  tauri: true,
  coreCall: vi.fn(),
  onCoreEvent: vi.fn((_topic: string, _cb: (data: unknown) => void) => () => {}),
  invoke: vi.fn()
}))

vi.mock('../core/core-client', () => ({
  isTauriRuntime: () => mockState.tauri,
  coreCall: (...args: unknown[]) => mockState.coreCall(...args),
  onCoreEvent: (topic: string, cb: (data: unknown) => void) => mockState.onCoreEvent(topic, cb)
}))

vi.mock('@tauri-apps/api/core', () => ({
  invoke: (...args: unknown[]) => mockState.invoke(...args)
}))

import { clearMetaStoreCache } from '../core/meta-store'
import { clearRepoAvatarCache, createTauriReposApi, pickBadgeColor } from './repos-api'

describe('repos-api', () => {
  beforeEach(() => {
    mockState.tauri = true
    mockState.coreCall.mockReset()
    mockState.onCoreEvent.mockReset()
    mockState.onCoreEvent.mockReturnValue(() => {})
    mockState.invoke.mockReset()
    clearMetaStoreCache()
    clearRepoAvatarCache()
  })

  it('maps core projects to Repo with meta overrides and fixed badge color', async () => {
    mockState.coreCall.mockImplementation(async (method: string) => {
      if (method === 'project.list') {
        return [
          { id: 7, path: 'D:/repo-a', name: 'repo-a', created_at: 1700000000 },
          { id: 8, path: 'D:/repo-b', name: 'repo-b', created_at: 1700000100, kind: 'folder' }
        ]
      }
      if (method === 'setting.get') {
        return {
          value: JSON.stringify({
            byId: { '7': { displayName: 'Custom A', projectGroupId: 'g1' } },
            order: ['8', '7']
          })
        }
      }
      return null
    })

    const api = createTauriReposApi()
    const repos = await api.list()

    expect(repos.map((r) => r.id)).toEqual(['8', '7'])
    expect(repos[0].kind).toBe('folder')
    expect(repos[1]).toMatchObject({
      id: '7',
      path: 'D:/repo-a',
      displayName: 'Custom A',
      badgeColor: pickBadgeColor('7'),
      addedAt: 1700000000 * 1000,
      kind: 'git',
      executionHostId: 'local',
      projectGroupId: 'g1'
    })
  })

  it('returns { repo } on add success and { error } without throwing on failure', async () => {
    const api = createTauriReposApi()

    mockState.coreCall.mockImplementation(async (method: string) => {
      if (method === 'project.add') {
        return { id: 12, path: 'D:/new-repo', name: 'new-repo', created_at: 1700000200 }
      }
      if (method === 'setting.get') return { value: null }
      return { ok: true }
    })

    const ok = await api.add({ path: 'D:/new-repo', displayName: 'New Repo' })
    expect('repo' in ok).toBe(true)
    if ('repo' in ok) {
      expect(ok.repo.id).toBe('12')
      expect(ok.repo.displayName).toBe('New Repo')
    }

    mockState.coreCall.mockRejectedValueOnce(new Error('not a git repository'))
    const fail = await api.add({ path: 'D:/not-git' })
    expect(fail).toEqual({ error: 'not a git repository' })
  })

  it('forwards kind: folder on add, preserves folder kind on update, and handles branch errors safely', async () => {
    const api = createTauriReposApi()

    mockState.coreCall.mockImplementation(async (method: string) => {
      if (method === 'project.add') {
        return {
          id: 15,
          path: 'D:/plain-folder',
          name: 'plain-folder',
          created_at: 1700000300,
          kind: 'folder'
        }
      }
      if (method === 'project.list') {
        return [
          {
            id: 15,
            path: 'D:/plain-folder',
            name: 'plain-folder',
            created_at: 1700000300,
            kind: 'folder'
          }
        ]
      }
      if (method === 'project.branches') {
        throw new Error('project is a folder, not a git repository')
      }
      if (method === 'setting.get') return { value: null }
      return { ok: true }
    })

    const added = await api.add({ path: 'D:/plain-folder', kind: 'folder' })
    expect(mockState.coreCall).toHaveBeenCalledWith('project.add', {
      path: 'D:/plain-folder',
      kind: 'folder'
    })
    expect('repo' in added && added.repo.kind).toBe('folder')

    const updated = await api.update({
      repoId: '15',
      updates: { displayName: 'Renamed Folder' }
    })
    expect(updated.kind).toBe('folder')
    expect(updated.displayName).toBe('Renamed Folder')

    expect(await api.getBaseRefDefault({ repoId: '15' })).toEqual({
      defaultBaseRef: null,
      remoteCount: 0
    })
    expect(await api.searchBaseRefs({ repoId: '15', query: 'main' })).toEqual([])
  })

  it('rethrows non-folder errors from project.branches', async () => {
    const api = createTauriReposApi()
    mockState.coreCall.mockRejectedValue(new Error('core disconnected'))

    await expect(api.getBaseRefDefault({ repoId: '1' })).rejects.toThrow('core disconnected')
    await expect(api.searchBaseRefs({ repoId: '1', query: 'main' })).rejects.toThrow(
      'core disconnected'
    )
  })

  it('searches base refs case-insensitively and returns default base ref', async () => {
    mockState.coreCall.mockResolvedValue({
      branches: ['main', 'feature/auth', 'fix/UI-bug'],
      current: 'main'
    })
    const api = createTauriReposApi()

    expect(await api.getBaseRefDefault({ repoId: '1' })).toEqual({
      defaultBaseRef: 'main',
      remoteCount: 0
    })
    expect(await api.searchBaseRefs({ repoId: '1', query: 'ui', limit: 5 })).toEqual(['fix/UI-bug'])
    expect(await api.searchBaseRefDetails({ repoId: '1', query: 'FEAT' })).toEqual([
      { refName: 'feature/auth', localBranchName: 'feature/auth' }
    ])
  })

  it('picks folders via tauri dialog plugin invoke', async () => {
    const api = createTauriReposApi()
    mockState.invoke.mockResolvedValueOnce(['D:/a', 'D:/b']).mockResolvedValueOnce('D:/single')

    expect(await api.pickFolders()).toEqual(['D:/a', 'D:/b'])
    expect(await api.pickFolder()).toBe('D:/single')
    expect(mockState.invoke).toHaveBeenCalledWith('plugin:dialog|open', {
      options: { directory: true, multiple: true }
    })
  })

  it('returns empty/safe values in non-Tauri mode without throwing', async () => {
    mockState.tauri = false
    const api = createTauriReposApi()

    expect(await api.list()).toEqual([])
    expect(await api.add({ path: 'D:/x' })).toEqual({ error: 'Tauri runtime tidak tersedia' })
    expect(await api.pickFolders()).toEqual([])
    expect(await api.pickFolder()).toBeNull()
    expect(await api.getBaseRefDefault({ repoId: '1' })).toEqual({
      defaultBaseRef: null,
      remoteCount: 0
    })
    expect(await api.searchBaseRefs({ repoId: '1', query: 'a' })).toEqual([])
    expect(mockState.coreCall).not.toHaveBeenCalled()
  })

  it('populates github repoIcon from project.avatar once per session and leaves null without repoIcon', async () => {
    let avatarCalls = 0
    mockState.coreCall.mockImplementation(async (method: string, params?: Record<string, unknown>) => {
      if (method === 'project.list') {
        return [
          {
            id: 1,
            path: 'D:/gh-ok',
            name: 'gh-ok',
            created_at: 1700000000,
            origin_url: 'https://github.com/octocat/Hello-World.git'
          },
          {
            id: 2,
            path: 'D:/gh-null',
            name: 'gh-null',
            created_at: 1700000100,
            origin_url: 'git@github.com:octocat/NoAvatar.git'
          },
          {
            id: 3,
            path: 'D:/gh-custom',
            name: 'gh-custom',
            created_at: 1700000200,
            origin_url: 'https://github.com/octocat/CustomIcon.git'
          },
          {
            id: 4,
            path: 'D:/gitlab',
            name: 'gitlab',
            created_at: 1700000300,
            origin_url: 'https://gitlab.com/octocat/Other.git'
          }
        ]
      }
      if (method === 'setting.get') {
        return {
          value: JSON.stringify({
            byId: { '3': { repoIcon: { type: 'lucide', name: 'Rocket' } } },
            order: []
          })
        }
      }
      if (method === 'project.avatar') {
        avatarCalls += 1
        return {
          data_url: params?.project_id === 1 ? 'data:image/png;base64,AAAA' : null
        }
      }
      return null
    })

    const api = createTauriReposApi()
    const first = await api.list()
    expect(first[0].repoIcon).toEqual({
      type: 'image',
      source: 'github',
      src: 'data:image/png;base64,AAAA',
      label: 'octocat/Hello-World'
    })
    expect(first[1].repoIcon).toBeUndefined()
    expect(first[2].repoIcon).toEqual({ type: 'lucide', name: 'Rocket' })
    expect(first[3].repoIcon).toBeUndefined()
    expect(avatarCalls).toBe(2)

    await api.list()
    expect(avatarCalls).toBe(2)
  })
})
