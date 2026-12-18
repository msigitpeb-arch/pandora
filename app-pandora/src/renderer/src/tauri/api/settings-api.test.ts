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
    value: { userAgent: 'Windows' }
  })
  return {
    tauri: true,
    coreStore: new Map<string, string>(),
    coreCall: vi.fn()
  }
})

vi.mock('../core/core-client', () => ({
  isTauriRuntime: () => mockState.tauri,
  coreCall: (...args: unknown[]) => mockState.coreCall(...args)
}))

import { clearCoreKvCache } from '../core/core-kv-store'
import { createTauriKeybindingsApi } from './keybindings-api'
import {
  createSafeDefaultSettings,
  createTauriSettingsStateApi,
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

describe('tauri persistence (settings, ui, session, onboarding, keybindings)', () => {
  beforeEach(() => {
    mockState.tauri = true
    mockState.coreStore.clear()
    mockState.coreCall.mockReset()
    setupCoreMock()
    clearCoreKvCache()
    window.localStorage.clear()
  })

  it('persists settings to core, notifies onChanged, and forces safeSettings', async () => {
    const safe = createSafeDefaultSettings()
    await hydrateTauriPersistence(safe)
    const api = createTauriSettingsStateApi(safe)
    const onChanged = vi.fn()
    const unsub = api.settings.onChanged(onChanged)

    const updated = await api.settings.set({
      theme: 'light',
      botsEnabled: true,
      claudeOAuthUsageEnabled: true
    })

    expect(updated.theme).toBe('light')
    expect(updated.botsEnabled).toBe(false)
    expect(updated.claudeOAuthUsageEnabled).toBe(false)
    expect(api.settings.getSync()?.theme).toBe('light')
    expect(api.settings.getSync()?.botsEnabled).toBe(false)
    expect(onChanged).toHaveBeenCalledTimes(1)
    expect(JSON.parse(mockState.coreStore.get('orca.settings') ?? '{}').theme).toBe('light')

    unsub()
  })

  it('persists ui, session, onboarding, and keybindings to core', async () => {
    const safe = createSafeDefaultSettings()
    await hydrateTauriPersistence(safe)
    const api = createTauriSettingsStateApi(safe)
    const kb = createTauriKeybindingsApi()

    await api.ui.set({ statusBarVisible: true })
    expect((await api.ui.get()).statusBarVisible).toBe(true)
    expect(JSON.parse(mockState.coreStore.get('orca.ui') ?? '{}').statusBarVisible).toBe(true)

    const currentSession = await api.session.get()
    await api.session.set({ ...currentSession, activeRepoId: 'repo-99' })
    expect((await api.session.get()).activeRepoId).toBe('repo-99')
    await expect(api.session.confirmRehydration?.('local', ['k1'])).resolves.toBeUndefined()
    await expect(api.session.releaseRehydrationBarrier?.('local')).resolves.toBeUndefined()

    const onboarding = await api.onboarding.update({ outcome: 'completed', lastCompletedStep: 5 })
    expect(onboarding.outcome).toBe('completed')
    expect(JSON.parse(mockState.coreStore.get('orca.onboarding') ?? '{}').outcome).toBe('completed')

    const kbListener = vi.fn()
    const unsubKb = kb.onChanged(kbListener)
    const snap = await kb.setAction({ actionId: 'app.settings', bindings: ['Ctrl+Shift+,'] })
    expect(snap.overrides['app.settings']).toEqual(['Ctrl+Shift+Comma'])
    expect(kbListener).toHaveBeenCalledTimes(1)
    expect(mockState.coreStore.has('orca.keybindings')).toBe(true)
    unsubKb()
  })

  it('migrates legacy localStorage keys once when core is empty', async () => {
    window.localStorage.setItem('orca.web.settings.v1', JSON.stringify({ theme: 'light', botsEnabled: true }))
    window.localStorage.setItem('orca.web.ui.v1', JSON.stringify({ statusBarVisible: true }))
    window.localStorage.setItem('orca.web.workspaceSession.v1', JSON.stringify({ activeRepoId: 'r1' }))
    window.localStorage.setItem('orca.web.onboarding.v1', JSON.stringify({ outcome: 'dismissed' }))
    window.localStorage.setItem(
      'orca.web.keybindings.v1',
      JSON.stringify({ version: 1, keybindings: {}, platforms: { win32: { 'app.settings': ['Ctrl+Alt+K'] } } })
    )

    const safe = createSafeDefaultSettings()
    await hydrateTauriPersistence(safe)
    const api = createTauriSettingsStateApi(safe)
    const kb = createTauriKeybindingsApi()

    expect((await api.settings.get()).theme).toBe('light')
    expect((await api.settings.get()).botsEnabled).toBe(false)
    expect((await api.ui.get()).statusBarVisible).toBe(true)
    expect((await api.session.get()).activeRepoId).toBe('r1')
    expect((await api.onboarding.get()).outcome).toBe('dismissed')
    expect((await kb.get()).overrides['app.settings']).toEqual(['Ctrl+Alt+K'])
    expect(mockState.coreStore.has('orca.settings')).toBe(true)
    expect(mockState.coreStore.has('orca.ui')).toBe(true)
    expect(mockState.coreStore.has('orca.workspaceSession')).toBe(true)
    expect(mockState.coreStore.has('orca.onboarding')).toBe(true)
    expect(mockState.coreStore.has('orca.keybindings')).toBe(true)
  })

  it('uses localStorage in non-Tauri mode without calling coreCall', async () => {
    mockState.tauri = false
    const safe = createSafeDefaultSettings()
    await hydrateTauriPersistence(safe)
    const api = createTauriSettingsStateApi(safe)
    const kb = createTauriKeybindingsApi()

    await api.settings.set({ theme: 'light', botsEnabled: true })
    await api.ui.set({ statusBarVisible: true })
    await kb.setAction({ actionId: 'app.settings', bindings: ['Ctrl+Alt+,'] })

    expect(mockState.coreCall).not.toHaveBeenCalled()
    expect(JSON.parse(window.localStorage.getItem('orca.web.settings.v1') ?? '{}').theme).toBe('light')
    expect(JSON.parse(window.localStorage.getItem('orca.web.settings.v1') ?? '{}').botsEnabled).toBe(false)
    expect(JSON.parse(window.localStorage.getItem('orca.web.ui.v1') ?? '{}').statusBarVisible).toBe(true)
    expect(window.localStorage.getItem('orca.web.keybindings.v1')).not.toBeNull()
  })

  it('marks unimplemented feature tips as seen in ui.get() even when legacy ui lacks them', async () => {
    window.localStorage.setItem('orca.web.ui.v1', JSON.stringify({ statusBarVisible: true }))
    const safe = createSafeDefaultSettings()
    await hydrateTauriPersistence(safe)
    const api = createTauriSettingsStateApi(safe)

    const ui = await api.ui.get()
    expect(ui.featureTipsSeenIds).toContain('agent-session-search')
    expect(ui.featureTipsSeenIds).toContain('cmd-j-palette')
  })
})
