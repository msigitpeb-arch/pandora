import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  getVersion: vi.fn()
}))

vi.mock('@tauri-apps/api/app', () => ({
  getVersion: (...args: unknown[]) => mocks.getVersion(...args)
}))

import { readAppVersion } from './app-version'

describe('readAppVersion', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.getVersion.mockResolvedValue('1.0.0-beta.4')
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('resolves 0.0.0-dev outside Tauri without calling getVersion', async () => {
    await expect(readAppVersion()).resolves.toBe('0.0.0-dev')
    expect(mocks.getVersion).not.toHaveBeenCalled()
  })

  it('resolves 0.0.0-dev when window exists without __TAURI_INTERNALS__', async () => {
    vi.stubGlobal('window', {})
    await expect(readAppVersion()).resolves.toBe('0.0.0-dev')
    expect(mocks.getVersion).not.toHaveBeenCalled()
  })

  it('returns mocked getVersion when window.__TAURI_INTERNALS__ is defined', async () => {
    vi.stubGlobal('window', { __TAURI_INTERNALS__: {} })
    await expect(readAppVersion()).resolves.toBe('1.0.0-beta.4')
    expect(mocks.getVersion).toHaveBeenCalledTimes(1)
  })
})
