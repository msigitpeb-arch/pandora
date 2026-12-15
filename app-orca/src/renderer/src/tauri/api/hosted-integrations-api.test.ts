import { describe, expect, it } from 'vitest'
import { createTauriHostedIntegrationsApi } from './hosted-integrations-api'
import { createTauriBrowserMobileApi, createTauriRuntimeApi } from './runtime-api'

describe('tauri hosted integrations and runtime stubs', () => {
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
})
