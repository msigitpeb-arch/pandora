import { beforeEach, describe, expect, it, vi } from 'vitest'

const mockState = vi.hoisted(() => {
  const storage = new Map<string, string>()
  const localStorage = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => {
      storage.set(key, value)
    },
    removeItem: (key: string) => {
      storage.delete(key)
    },
    clear: () => {
      storage.clear()
    }
  }
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { localStorage }
  })
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { userAgent: 'Windows', platform: 'Win32' }
  })
  return {
    tauri: true,
    coreStore: new Map<string, string>(),
    coreCall: vi.fn()
  }
})

vi.mock('../core/core-client', () => ({
  isTauriRuntime: () => mockState.tauri,
  coreCall: (...args: unknown[]) => mockState.coreCall(...args),
  onCoreEvent: () => () => {},
  onCoreReconnect: vi.fn(() => () => {})
}))

import { createJsonSchemaCache } from '../../lib/editor/monaco/json-schema-cache'
import { createTauriPreloadApi, installTauriPreloadApi } from '../tauri-preload-api'
import { clearCoreKvCache } from '../core/core-kv-store'
import { PROVIDER_ACCOUNT_UNSUPPORTED_MESSAGE } from './accounts-unsupported'
import {
  createSafeDefaultSettings,
  createTauriSettingsStateApi,
  FORCED_SAFE_SETTINGS,
  hydrateTauriPersistence
} from './settings-api'

function setupCoreMock(): void {
  mockState.coreCall.mockImplementation(async (method: string, params?: Record<string, unknown>) => {
    const key = typeof params?.key === 'string' ? params.key : ''
    if (method === 'setting.get') {
      return { value: mockState.coreStore.get(key) ?? null }
    }
    if (method === 'setting.set') {
      mockState.coreStore.set(key, String(params?.value ?? ''))
      return { ok: true }
    }
    return null
  })
}

describe('Tauri safe defaults and unsupported stubs', () => {
  beforeEach(() => {
    mockState.tauri = true
    mockState.coreStore.clear()
    mockState.coreCall.mockReset()
    setupCoreMock()
    clearCoreKvCache()
    window.localStorage.clear()
  })

  it('forces safe settings even when stored settings contain risky flags or accounts', async () => {
    mockState.coreStore.set(
      'orca.settings',
      JSON.stringify({
        autoRenameBranchFromWork: true,
        tabAutoGenerateTitle: true,
        editorRemoteJsonSchemas: true,
        geminiCliOAuthEnabled: true,
        telemetry: { optedIn: true, installId: 'old-id', existedBeforeTelemetryRelease: false },
        nativeChatResumeWorkOnRestart: true,
        nativeChatAutoContinueAfterUsageLimit: true,
        nativeChatLinkPreviews: true,
        nativeChatPermissionMode: 'full-access',
        agentStateRulesLiveUpdates: true,
        codexShareHistoryAcrossAccounts: true,
        claudeOAuthUsageEnabled: true,
        agentPermissionDefault: 'full-access',
        codexManagedAccounts: [{ id: 'c1', email: 'a@example.com' }],
        activeCodexManagedAccountId: 'c1',
        claudeManagedAccounts: [{ id: 'cl1', email: 'b@example.com' }],
        activeClaudeManagedAccountId: 'cl1'
      })
    )

    const safe = createSafeDefaultSettings()
    await hydrateTauriPersistence(safe)
    const api = createTauriSettingsStateApi(safe)
    const loaded = await api.settings.get()
    const synced = api.settings.getSync()

    expect(loaded.autoRenameBranchFromWork).toBe(false)
    expect(loaded.tabAutoGenerateTitle).toBe(false)
    expect(loaded.editorRemoteJsonSchemas).toBe(false)
    expect(loaded.geminiCliOAuthEnabled).toBe(false)
    expect(loaded.telemetry?.optedIn).toBe(false)
    expect(loaded.nativeChatResumeWorkOnRestart).toBe(false)
    expect(loaded.nativeChatAutoContinueAfterUsageLimit).toBe(false)
    expect(loaded.nativeChatLinkPreviews).toBe(false)
    expect(loaded.nativeChatPermissionMode).toBe('ask')
    expect(loaded.agentStateRulesLiveUpdates).toBe(false)
    expect(loaded.codexShareHistoryAcrossAccounts).toBe(false)
    expect(loaded.codexManagedAccounts).toEqual([])
    expect(loaded.activeCodexManagedAccountId).toBeNull()
    expect(loaded.claudeManagedAccounts).toEqual([])
    expect(loaded.activeClaudeManagedAccountId).toBeNull()
    expect(synced?.autoRenameBranchFromWork).toBe(false)
    expect(synced?.telemetry?.optedIn).toBe(false)
  })

  it('rejects provider account mutations with CLI login guidance and never calls core', async () => {
    const api = createTauriPreloadApi()
    mockState.coreCall.mockClear()

    await expect(api.claudeAccounts?.list()).resolves.toEqual({
      accounts: [],
      activeAccountId: null,
      activeAccountIdsByRuntime: { host: null, wsl: {} }
    })
    await expect(api.codexAccounts?.list()).resolves.toEqual({
      accounts: [],
      activeAccountId: null,
      activeAccountIdsByRuntime: { host: null, wsl: {} }
    })

    const expectedMsg = PROVIDER_ACCOUNT_UNSUPPORTED_MESSAGE
    await expect(api.claudeAccounts?.add()).rejects.toThrow(expectedMsg)
    await expect(api.claudeAccounts?.select({ accountId: 'x' })).rejects.toThrow(expectedMsg)
    await expect(api.claudeAccounts?.reauthenticate({ accountId: 'x' })).rejects.toThrow(expectedMsg)
    await expect(api.claudeAccounts?.remove({ accountId: 'x' })).rejects.toThrow(expectedMsg)
    await expect(api.claudeAccounts?.rename({ accountId: 'x', displayName: 'n' })).rejects.toThrow(
      expectedMsg
    )
    await expect(api.claudeAccounts?.cancelPendingLogin()).rejects.toThrow(expectedMsg)

    await expect(api.codexAccounts?.add()).rejects.toThrow(expectedMsg)
    await expect(api.codexAccounts?.select({ accountId: 'x' })).rejects.toThrow(expectedMsg)
    await expect(api.codexAccounts?.reauthenticate({ accountId: 'x' })).rejects.toThrow(expectedMsg)
    await expect(api.codexAccounts?.remove({ accountId: 'x' })).rejects.toThrow(expectedMsg)
    await expect(api.codexAccounts?.rename({ accountId: 'x', displayName: 'n' })).rejects.toThrow(
      expectedMsg
    )
    await expect(api.codexAccounts?.cancelPendingLogin()).rejects.toThrow(expectedMsg)
    await expect(api.codexAccounts?.listStalePanes({ ptyIds: ['1'] })).rejects.toThrow(expectedMsg)
    await expect(api.codexAccounts?.forgetStalePanes({ ptyIds: ['1'] })).rejects.toThrow(expectedMsg)

    const unsubAntigravity = api.antigravityAccounts?.onSelectedElsewhere(() => {})
    expect(typeof unsubAntigravity).toBe('function')
    unsubAntigravity?.()

    expect((await api.grokAccounts?.getStatus())?.signedIn).toBe(false)
    expect((await api.cursorAccounts?.getStatus())?.signedIn).toBe(false)
    expect((await api.copilotAccounts?.getStatus())?.signedIn).toBe(false)
    expect(mockState.coreCall).not.toHaveBeenCalled()
  })

  it('returns disabled results for diagnostics, feedback, and crashReports without calling core', async () => {
    const api = createTauriPreloadApi()
    mockState.coreCall.mockClear()

    await expect(api.crashReports?.getLatestPending()).resolves.toBeNull()
    await expect(
      api.crashReports?.submit({ githubLogin: null, githubEmail: null })
    ).resolves.toMatchObject({ ok: false })
    await expect(api.crashReports?.copyLatestDiagnostics()).resolves.toMatchObject({ ok: false })
    api.crashReports?.recordBreadcrumb({ name: 'test' })

    await expect(api.diagnostics?.getStatus()).resolves.toMatchObject({
      localFileEnabled: false,
      bundleEnabled: false,
      disabledReason: 'orca_diagnostics_disabled'
    })
    await expect(api.diagnostics?.uploadBundle('sub-1')).resolves.toEqual({ canceled: true })
    await expect(api.feedback?.submit({ feedback: 'hi', githubLogin: null, githubEmail: null })).resolves.toMatchObject({
      ok: false,
      status: null
    })
    await expect(api.telemetryGetConsentState?.()).resolves.toEqual({
      effective: 'disabled',
      reason: 'orca_disabled'
    })

    expect(mockState.coreCall).not.toHaveBeenCalled()
  })

  it('returns unconfigured/empty shapes for usage, credentials, cloud, and AI helpers', async () => {
    const api = createTauriPreloadApi()
    mockState.coreCall.mockClear()

    expect((await api.opencodeGoCredentials?.saveApiKey('secret'))?.apiKeyConfigured).toBe(false)
    expect((await api.minimaxCredentials?.saveApiKey('secret'))?.configured).toBe(false)
    expect((await api.zcodePlanCredentials?.saveApiKey('secret'))?.apiKeyConfigured).toBe(false)
    expect((await api.deepseekCredentials?.saveApiKey('secret'))?.apiKeyConfigured).toBe(false)
    expect((await api.claudeUsage?.getScanState())?.enabled).toBe(false)
    expect((await api.codexUsage?.getScanState())?.enabled).toBe(false)
    expect((await api.openCodeUsage?.getScanState())?.enabled).toBe(false)
    expect((await api.museUsage?.getScanState())?.enabled).toBe(false)

    await expect(api.orcaProfiles?.authStatus()).resolves.toMatchObject({
      configured: false,
      state: 'unconfigured'
    })
    await expect(api.orcaProfiles?.connectCurrent()).resolves.toMatchObject({
      status: 'unconfigured'
    })
    await expect(api.oauthLoopback?.open({ path: '/cb' })).resolves.toBeNull()
    await expect(api.googleSetup?.saveAppFile({ text: '{}', name: 'a.json' })).resolves.toBe(false)
    await expect(api.slackHandOff?.redeem({ code: 'abc' })).resolves.toMatchObject({ ok: false })
    await expect(api.bitbucket?.connect({ authMode: 'token', accessToken: 't' })).resolves.toMatchObject({
      ok: false
    })
    await expect(api.aiVault?.resolveSessionTitles({ requests: [] })).resolves.toEqual({ titles: [] })
    await expect(
      api.jira?.generateIssueSummary({
        siteId: 's',
        requestId: 'r',
        draftId: 'd',
        description: 'desc'
      })
    ).resolves.toMatchObject({ success: false })
    expect(mockState.coreCall).not.toHaveBeenCalled()
  })

  it('provides valid boot fallback stubs with zero fallback warnings and blocks remote JSON schemas', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      installTauriPreloadApi()

      await expect(window.api.plugins.listLanguagePacks()).resolves.toEqual([])
      const unsubPrompt = window.api.browser.onPagePromptClosed(() => {})
      expect(typeof unsubPrompt).toBe('function')
      unsubPrompt()

      expect(() =>
        window.api.nativeChat.publishVisualGuestTheme?.({
          colorScheme: 'dark',
          tokens: {}
        })
      ).not.toThrow()

      const unsubResume = window.api.ui.onSystemResumed(() => {})
      expect(typeof unsubResume).toBe('function')
      unsubResume()

      const unsubSpace = window.api.workspaceSpace.onWindowStateRequested?.(() => {})
      expect(typeof unsubSpace).toBe('function')
      unsubSpace?.()

      await expect(window.api.pty.management.asyncIoHealth()).resolves.toEqual({
        state: 'unsupported'
      })
      expect(() => window.api.ephemeralVm.publishPendingCheckouts([])).not.toThrow()

      const fallbackWarns = warnSpy.mock.calls.filter((call) =>
        String(call[0]).includes('has no web implementation')
      )
      expect(fallbackWarns).toEqual([])
    } finally {
      warnSpy.mockRestore()
    }

    const remoteLoad = vi.fn()
    const cache = createJsonSchemaCache(remoteLoad, () => Boolean(FORCED_SAFE_SETTINGS.editorRemoteJsonSchemas))
    await expect(cache.read('https://json.schemastore.org/package.json')).rejects.toThrow(
      'Remote JSON schemas are disabled'
    )
    expect(remoteLoad).not.toHaveBeenCalled()
  })

  it('keeps settings ui methods next to paste support', () => {
    const api = createTauriPreloadApi()
    expect(typeof api.ui?.get).toBe('function')
    expect(typeof api.ui?.set).toBe('function')
    expect(typeof api.ui?.recordFeatureInteraction).toBe('function')
    expect(typeof api.ui?.saveClipboardImageAsTempFile).toBe('function')
    expect(typeof api.ui?.onSystemResumed).toBe('function')
  })
})
