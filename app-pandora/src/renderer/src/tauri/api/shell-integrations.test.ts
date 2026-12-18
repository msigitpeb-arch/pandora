import { beforeEach, describe, expect, it, vi } from 'vitest'

const mockState = vi.hoisted(() => ({
  tauri: true,
  coreCall: vi.fn(),
  invoke: vi.fn()
}))

vi.mock('../core/core-client', () => ({
  isTauriRuntime: () => mockState.tauri,
  coreCall: (...args: unknown[]) => mockState.coreCall(...args)
}))

vi.mock('@tauri-apps/api/core', () => ({
  invoke: (...args: unknown[]) => mockState.invoke(...args)
}))

import { createTauriIntegrationsApi } from './integrations-api'
import { createTauriShellApi } from './shell-api'
import { createTauriUiWindowApi } from './window-api'

describe('tauri shell, clipboard, and preflight apis', () => {
  beforeEach(() => {
    mockState.tauri = true
    mockState.coreCall.mockReset()
    mockState.invoke.mockReset()
  })

  it('shell.openInFileManager calls open_path and maps success/error results', async () => {
    const shell = createTauriShellApi()

    mockState.invoke.mockResolvedValueOnce(undefined)
    expect(await shell.openInFileManager?.('D:/repo', 'local')).toEqual({ ok: true })
    expect(mockState.invoke).toHaveBeenCalledWith('open_path', { path: 'D:/repo' })

    mockState.invoke.mockRejectedValueOnce(new Error('path tidak ditemukan di disk'))
    expect(await shell.openInFileManager?.('D:/missing', 'local')).toEqual({
      ok: false,
      reason: 'not-found'
    })

    mockState.invoke.mockRejectedValueOnce(new Error('path harus absolut'))
    expect(await shell.openInFileManager?.('relative', 'local')).toEqual({
      ok: false,
      reason: 'not-absolute'
    })
  })

  it('shell.openUrl, pickDirectory, and openInExternalEditor behave as expected', async () => {
    const shell = createTauriShellApi()

    await shell.openUrl?.('https://example.com')
    expect(mockState.invoke).toHaveBeenCalledWith('open_external_url', {
      url: 'https://example.com'
    })

    mockState.invoke.mockResolvedValueOnce('D:/chosen')
    expect(await shell.pickDirectory?.({ defaultPath: 'D:/' })).toBe('D:/chosen')
    expect(mockState.invoke).toHaveBeenCalledWith('plugin:dialog|open', {
      options: { directory: true, defaultPath: 'D:/' }
    })

    expect(await shell.openInExternalEditor?.({ path: 'D:/a', ownerHostId: 'local' })).toEqual({
      ok: false,
      reason: 'launch-failed'
    })
  })

  it('clipboard methods catch errors without throwing', async () => {
    const ui = createTauriUiWindowApi()
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        readText: vi.fn().mockRejectedValue(new Error('denied')),
        writeText: vi.fn().mockRejectedValue(new Error('denied'))
      }
    })

    expect(await ui.readClipboardText?.()).toBe('')
    await expect(ui.writeClipboardText?.('hello')).resolves.toBeUndefined()
    warnSpy.mockRestore()
  })

  it('preflight.check maps preflight.git in Tauri mode and stays true in non-Tauri mode', async () => {
    const { preflight } = createTauriIntegrationsApi()

    mockState.coreCall.mockResolvedValueOnce({ installed: true, version: '2.45.0' })
    const ok = await preflight.check()
    expect(mockState.coreCall).toHaveBeenCalledWith('preflight.git', {})
    expect(ok.git.installed).toBe(true)
    expect(ok.gh.installed).toBe(false)

    mockState.coreCall.mockResolvedValueOnce({ installed: false })
    expect((await preflight.check()).git.installed).toBe(false)

    mockState.tauri = false
    mockState.coreCall.mockClear()
    expect((await preflight.check()).git.installed).toBe(true)
    expect(mockState.coreCall).not.toHaveBeenCalled()
  })
})
