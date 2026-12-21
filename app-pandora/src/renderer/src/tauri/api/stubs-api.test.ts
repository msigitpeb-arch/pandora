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
  return { coreStore: new Map<string, string>(), coreCall: vi.fn() }
})

vi.mock('@tauri-apps/plugin-updater', () => ({
  check: vi.fn().mockResolvedValue(null)
}))

vi.mock('@tauri-apps/plugin-process', () => ({
  relaunch: vi.fn().mockResolvedValue(undefined)
}))

vi.mock('@tauri-apps/api/app', () => ({
  getVersion: vi.fn().mockResolvedValue('1.0.0-beta.4')
}))

vi.mock('../core/core-client', () => ({
  isTauriRuntime: () => false,
  coreCall: (...args: unknown[]) => mockState.coreCall(...args)
}))

import { clearCoreKvCache } from '../core/core-kv-store'
import { createTauriPermissionsStubApi } from './permissions-stub-api'
import { createTauriBrowserMobileApi } from './runtime-api'
import { createSafeDefaultSettings, createTauriSettingsStateApi } from './settings-api'
import { createTauriSpeechApi } from './speech-api'
import { createTauriUpdaterApi } from './updater-api'

describe('tauri safe stubs', () => {
  beforeEach(() => {
    clearCoreKvCache()
    window.localStorage.clear()
  })

  it('updater returns idle status and refuses install before download', async () => {
    const updater = createTauriUpdaterApi()
    expect(await updater.getStatus()).toEqual({ state: 'idle' })
    await expect(updater.check()).resolves.toBeUndefined()
    expect(await updater.quitAndInstall()).toEqual({
      accepted: false,
      reason: 'version-mismatch'
    })
    expect(typeof updater.onStatus(() => {})).toBe('function')
  })

  it('speech returns empty model states and catalog', async () => {
    const speech = createTauriSpeechApi()
    expect(await speech.getModelStates()).toEqual([])
    expect(await speech.getCatalog()).toEqual([])
  })

  it('permissions and browserPasswords stubs return structured availability', async () => {
    const { computerUsePermissions } = createTauriPermissionsStubApi()
    const cuStatus = await computerUsePermissions.getStatus()
    expect(Array.isArray(cuStatus.permissions)).toBe(true)

    const { browserPasswords } = createTauriBrowserMobileApi()
    const pwStatus = await browserPasswords.getStatus({ browserProfileId: 'default' })
    expect(pwStatus?.availability.available).toBe(false)
  })

  it('ui.get and ui.recordFeatureInteraction provide featureInteractions', async () => {
    const { ui } = createTauriSettingsStateApi(createSafeDefaultSettings())
    const initial = await ui.get()
    expect(initial.featureInteractions).toEqual({})
    expect(Array.isArray(initial.contextualToursSeenIds)).toBe(true)

    const updated = await ui.recordFeatureInteraction?.('workspace-board')
    expect(updated?.featureInteractions?.['workspace-board']?.interactionCount).toBe(1)
  })
})
