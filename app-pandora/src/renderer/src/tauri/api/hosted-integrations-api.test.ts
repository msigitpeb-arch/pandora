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

import { createTauriHostedIntegrationsApi } from './hosted-integrations-api'
import { createTauriBrowserMobileApi, createTauriRuntimeApi } from './runtime-api'
import { clearRepoAvatarCache } from './repos-api'

describe('tauri hosted integrations and runtime stubs', () => {
  beforeEach(() => {
    mockState.tauri = true
    mockState.coreCall.mockReset()
    clearRepoAvatarCache()
  })

  it('returns empty structured session inventory for session.tabs.listAll', async () => {
    const runtime = createTauriRuntimeApi()
    const res = await runtime.call({ method: 'session.tabs.listAll', params: {} })
    expect(res).toEqual({
      id: 'tauri-session-tabs-list-all',
      ok: true,
      result: { snapshots: [], authoritative: true },
      _meta: { runtimeId: 'tauri-local' }
    })
  })

  it('returns valid unavailable/empty stubs for hooks, gh, hostedReview, and browser', async () => {
    const { hooks, gh, hostedReview } = createTauriHostedIntegrationsApi()
    const { browser } = createTauriBrowserMobileApi()

    const hookRes = await hooks.check({ repoId: 'r1' })
    expect(hookRes).toEqual({
      status: 'ok',
      hasHooks: false,
      hooks: null,
      mayNeedUpdate: false
    })
    expect(hookRes.unavailable).toBeUndefined()

    const workItems = await gh.listWorkItems({ repoPath: '/repo' })
    expect(workItems.items).toEqual([])
    expect(workItems.sources.originCandidate).toBeNull()

    const reviewOutcome = await hostedReview.forBranch({
      repoPath: '/repo',
      branch: 'main',
      reportReadOutcome: true
    })
    expect(reviewOutcome).toEqual({ review: null, readOutcome: 'cached' })
    await expect(hostedReview.forBranch({ repoPath: '/repo', branch: 'main' })).resolves.toBeNull()
    await expect(browser.sessionListProfiles()).resolves.toEqual([])
  })

  it('reports GitHub and GitLab rate limits as unavailable without calling core', async () => {
    const { gh, gl } = createTauriHostedIntegrationsApi()
    await expect(gh.rateLimit()).resolves.toMatchObject({ ok: false })
    await expect(gl.rateLimit()).resolves.toMatchObject({ ok: false })
    expect(mockState.coreCall).not.toHaveBeenCalled()
  })

  it('parses github repoSlug from origin_url and keeps repoUpstream null', async () => {
    mockState.coreCall.mockImplementation(async (method: string) => {
      if (method === 'project.list') {
        return [
          {
            id: 10,
            path: 'D:\\work\\hello',
            name: 'hello',
            created_at: 1700000000,
            origin_url: 'https://github.com/octocat/Hello-World.git'
          },
          {
            id: 11,
            path: 'D:/work/ssh-repo',
            name: 'ssh-repo',
            created_at: 1700000100,
            origin_url: 'git@github.com:octo-org/ssh-app.git'
          },
          {
            id: 12,
            path: 'D:/work/gitlab-repo',
            name: 'gitlab-repo',
            created_at: 1700000200,
            origin_url: 'https://gitlab.com/octocat/private.git'
          }
        ]
      }
      return null
    })

    const { gh } = createTauriHostedIntegrationsApi()
    expect(await gh.repoSlug({ repoPath: 'D:/work/hello', repoId: '10' })).toEqual({
      owner: 'octocat',
      repo: 'Hello-World',
      host: 'github.com'
    })
    expect(await gh.repoSlug({ repoPath: 'D:/work/ssh-repo' })).toEqual({
      owner: 'octo-org',
      repo: 'ssh-app',
      host: 'github.com'
    })
    expect(await gh.repoSlug({ repoPath: 'D:/work/gitlab-repo', repoId: '12' })).toBeNull()
    expect(await gh.repoUpstream({ repoPath: 'D:/work/hello', repoId: '10' })).toBeNull()
  })
})
