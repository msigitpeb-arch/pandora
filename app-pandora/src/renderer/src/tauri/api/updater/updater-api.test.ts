import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DownloadEvent } from '@tauri-apps/plugin-updater'
import type { UpdateStatus } from '../../../../../shared/updater/update-status-types'

const mocks = vi.hoisted(() => ({
  check: vi.fn(),
  relaunch: vi.fn(),
  getVersion: vi.fn()
}))

vi.mock('@tauri-apps/plugin-updater', () => ({
  check: (...args: unknown[]) => mocks.check(...args)
}))

vi.mock('@tauri-apps/plugin-process', () => ({
  relaunch: (...args: unknown[]) => mocks.relaunch(...args)
}))

vi.mock('@tauri-apps/api/app', () => ({
  getVersion: (...args: unknown[]) => mocks.getVersion(...args)
}))

import { createTauriUpdaterApi, startAutomaticUpdateCheck } from './updater-api'
import { resetUpdaterState } from './updater-state'

function createMockUpdate(
  version: string,
  downloadImpl?: (onEvent?: (event: DownloadEvent) => void) => Promise<void>,
  installImpl?: () => Promise<void>
) {
  return {
    version,
    currentVersion: '1.0.0-beta.4',
    available: true,
    download: vi.fn(
      downloadImpl ??
        (async (onEvent?: (event: DownloadEvent) => void) => {
          onEvent?.({ event: 'Started', data: { contentLength: 200 } })
          onEvent?.({ event: 'Progress', data: { chunkLength: 100 } })
          onEvent?.({ event: 'Progress', data: { chunkLength: 100 } })
          onEvent?.({ event: 'Finished' })
        })
    ),
    install: vi.fn(installImpl ?? (async () => undefined)),
    downloadAndInstall: vi.fn(async () => undefined),
    close: vi.fn(async () => undefined)
  }
}

describe('tauri updater api', () => {
  beforeEach(() => {
    resetUpdaterState()
    vi.clearAllMocks()
    mocks.getVersion.mockResolvedValue('1.0.0-beta.4')
    mocks.relaunch.mockResolvedValue(undefined)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('returns real app version from @tauri-apps/api/app', async () => {
    vi.stubGlobal('window', { __TAURI_INTERNALS__: {} })
    const updater = createTauriUpdaterApi()
    await expect(updater.getVersion()).resolves.toBe('1.0.0-beta.4')
  })

  it('check sets available with version and releaseUrl', async () => {
    const update = createMockUpdate('1.2.0')
    mocks.check.mockResolvedValue(update)
    const updater = createTauriUpdaterApi()
    const statuses: UpdateStatus[] = []
    updater.onStatus((s) => statuses.push(s))

    await updater.check()

    expect(statuses[0]).toEqual({ state: 'checking', userInitiated: true })
    expect(statuses[1]).toEqual({
      state: 'available',
      version: '1.2.0',
      releaseUrl: 'https://github.com/msigitpeb-arch/pandora/releases/tag/v1.2.0',
      changelog: null
    })
    expect(statuses[1]).toMatchObject({
      state: 'available',
      releaseUrl: expect.stringMatching(
        /^https:\/\/github\.com\/msigitpeb-arch\/pandora\/releases\/tag\/v/
      )
    })
  })

  it('check sets not-available when check returns null', async () => {
    mocks.check.mockResolvedValue(null)
    const updater = createTauriUpdaterApi()

    await updater.check()

    expect(await updater.getStatus()).toEqual({ state: 'not-available', userInitiated: true })
  })

  it('check sets userInitiated error when check throws', async () => {
    mocks.check.mockRejectedValue(new Error('network down'))
    const updater = createTauriUpdaterApi()

    await updater.check()

    expect(await updater.getStatus()).toEqual({
      state: 'error',
      message: 'network down',
      userInitiated: true,
      retryable: true
    })
  })

  it('download emits downloading with percent then downloaded', async () => {
    const update = createMockUpdate('1.2.0')
    mocks.check.mockResolvedValue(update)
    const updater = createTauriUpdaterApi()
    const statuses: UpdateStatus[] = []
    updater.onStatus((s) => statuses.push(s))

    await updater.check()
    await updater.download()

    expect(statuses).toContainEqual({ state: 'downloading', version: '1.2.0', percent: 0 })
    expect(statuses).toContainEqual({ state: 'downloading', version: '1.2.0', percent: 50 })
    expect(statuses).toContainEqual({ state: 'downloading', version: '1.2.0', percent: 100 })
    expect(statuses[statuses.length - 1]).toEqual({ state: 'downloaded', version: '1.2.0' })
    expect(await updater.getInstallReadiness()).toEqual({ ok: true })
  })

  it('download uses percent 0 when contentLength is unknown', async () => {
    const update = createMockUpdate('1.2.0', async (onEvent) => {
      onEvent?.({ event: 'Started', data: {} })
      onEvent?.({ event: 'Progress', data: { chunkLength: 64 } })
      onEvent?.({ event: 'Finished' })
    })
    mocks.check.mockResolvedValue(update)
    const updater = createTauriUpdaterApi()
    const statuses: UpdateStatus[] = []
    updater.onStatus((s) => statuses.push(s))

    await updater.check()
    await updater.download()

    expect(statuses).toContainEqual({ state: 'downloading', version: '1.2.0', percent: 0 })
    expect(statuses[statuses.length - 1]).toEqual({ state: 'downloaded', version: '1.2.0' })
  })

  it('quitAndInstall calls install then relaunch and returns accepted', async () => {
    const update = createMockUpdate('1.2.0')
    mocks.check.mockResolvedValue(update)
    const updater = createTauriUpdaterApi()

    await updater.check()
    await updater.download()
    const result = await updater.quitAndInstall()

    expect(result).toEqual({ accepted: true })
    expect(update.install).toHaveBeenCalledTimes(1)
    expect(mocks.relaunch).toHaveBeenCalledTimes(1)
    expect(update.install.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.relaunch.mock.invocationCallOrder[0]
    )
  })

  it('quitAndInstall before download returns accepted: false', async () => {
    const updater = createTauriUpdaterApi()
    await expect(updater.quitAndInstall()).resolves.toEqual({
      accepted: false,
      reason: 'version-mismatch'
    })
    expect(await updater.getInstallReadiness()).toEqual({
      ok: false,
      reason: 'version-mismatch'
    })
  })

  it('startAutomaticUpdateCheck off never calls check', async () => {
    await startAutomaticUpdateCheck('off')
    expect(mocks.check).not.toHaveBeenCalled()
  })

  it('startAutomaticUpdateCheck notify sets available without downloading', async () => {
    const update = createMockUpdate('1.3.0')
    mocks.check.mockResolvedValue(update)
    const updater = createTauriUpdaterApi()

    await startAutomaticUpdateCheck('notify')

    expect(update.download).not.toHaveBeenCalled()
    expect(await updater.getStatus()).toEqual({
      state: 'available',
      version: '1.3.0',
      releaseUrl: 'https://github.com/msigitpeb-arch/pandora/releases/tag/v1.3.0',
      changelog: null
    })
  })

  it('startAutomaticUpdateCheck auto downloads with automaticDownload flag', async () => {
    const update = createMockUpdate('1.4.0')
    mocks.check.mockResolvedValue(update)
    const updater = createTauriUpdaterApi()
    const statuses: UpdateStatus[] = []
    updater.onStatus((s) => statuses.push(s))

    await startAutomaticUpdateCheck('auto')

    expect(update.download).toHaveBeenCalledTimes(1)
    expect(statuses).toContainEqual({
      state: 'downloading',
      version: '1.4.0',
      percent: 50,
      automaticDownload: true
    })
    expect(statuses[statuses.length - 1]).toEqual({
      state: 'downloaded',
      version: '1.4.0',
      automaticDownload: true
    })
  })

  it('startAutomaticUpdateCheck leaves status idle when background check fails', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    mocks.check.mockRejectedValue(new Error('bad pubkey'))
    const updater = createTauriUpdaterApi()

    await startAutomaticUpdateCheck('notify')

    expect(await updater.getStatus()).toEqual({ state: 'idle' })
    expect(warnSpy).toHaveBeenCalledTimes(1)
    warnSpy.mockRestore()
  })
})
