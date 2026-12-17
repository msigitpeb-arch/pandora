import { afterEach, describe, expect, it, vi } from 'vitest'

const mockState = vi.hoisted(() => ({
  tauri: false
}))

vi.mock('@/tauri/core/core-client', () => ({
  isTauriRuntime: () => mockState.tauri
}))

import type { Translate } from '@/i18n/use-translate'
import { getFallbackCommandName, getInstallDescription } from './CliSection'

const identityTranslate = ((_key: string, defaultValue?: string) => defaultValue ?? '') as Translate

describe('CliSection Tauri CLI text', () => {
  afterEach(() => {
    mockState.tauri = false
  })

  it('uses pandora command and descriptions in Tauri across platforms', () => {
    mockState.tauri = true
    expect(getFallbackCommandName('win32')).toBe('pandora')
    expect(getFallbackCommandName('darwin')).toBe('pandora')
    expect(getFallbackCommandName('linux')).toBe('pandora')
    expect(getInstallDescription('win32', identityTranslate)).toBe(
      'Register `pandora` in your user PATH.'
    )
    expect(getInstallDescription('darwin', identityTranslate)).toBe(
      'Register `pandora` in /usr/local/bin.'
    )
    expect(getInstallDescription('linux', identityTranslate)).toBe(
      'Register `pandora` in ~/.local/bin.'
    )
  })

  it('keeps original orca command and descriptions outside Tauri', () => {
    mockState.tauri = false
    expect(getFallbackCommandName('win32')).toBe('orca')
    expect(getFallbackCommandName('darwin')).toBe('orca')
    expect(getFallbackCommandName('linux')).toBe('orca-ide')
    expect(getInstallDescription('win32', identityTranslate)).toBe(
      'Register `orca` in your user PATH.'
    )
    expect(getInstallDescription('darwin', identityTranslate)).toBe(
      'Register `orca` in /usr/local/bin.'
    )
    expect(getInstallDescription('linux', identityTranslate)).toBe(
      'Register `orca-ide` in ~/.local/bin.'
    )
  })
})
