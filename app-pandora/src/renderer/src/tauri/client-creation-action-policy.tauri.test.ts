import { afterEach, describe, expect, it } from 'vitest'
import { buildTabCreateMenuOptions } from '../components/tab-bar/create-menu/tab-create-menu-options'
import { resolveClientCreationActionPolicy } from '../lib/workspace/creation/surface-policy/client-creation-action-policy'

const tauriGlobal = globalThis as { __PANDORA_TAURI__?: boolean }

describe('Tauri + menu client creation action policy', () => {
  const originalFlag = tauriGlobal.__PANDORA_TAURI__

  afterEach(() => {
    if (originalFlag === undefined) {
      delete tauriGlobal.__PANDORA_TAURI__
    } else {
      tauriGlobal.__PANDORA_TAURI__ = originalFlag
    }
  })

  it('disables managed browser and mobile emulator with reasons on tauri surface', () => {
    const policy = resolveClientCreationActionPolicy({
      surface: 'tauri',
      runtimeStatus: null
    })

    expect(policy['managed-browser']).toEqual({
      state: 'disabled',
      reason:
        'Not available in Pandora yet. Managed browser tabs will arrive in a later Pandora release.'
    })
    expect(policy['mobile-emulator']).toEqual({
      state: 'disabled',
      reason:
        'Not available in Pandora yet. Mobile emulator tabs will arrive in a later Pandora release.'
    })
  })

  it('disables browser and emulator when __PANDORA_TAURI__ is true even if surface is electron', () => {
    tauriGlobal.__PANDORA_TAURI__ = true
    const policy = resolveClientCreationActionPolicy({
      surface: 'electron',
      runtimeStatus: null
    })

    expect(policy['managed-browser'].state).toBe('disabled')
    expect(policy['mobile-emulator'].state).toBe('disabled')
    if (policy['managed-browser'].state === 'disabled') {
      expect(policy['managed-browser'].reason).toContain('Not available in Pandora yet')
    }
    if (policy['mobile-emulator'].state === 'disabled') {
      expect(policy['mobile-emulator'].reason).toContain('Not available in Pandora yet')
    }
  })

  it('keeps electron enabled when __PANDORA_TAURI__ is not set', () => {
    delete tauriGlobal.__PANDORA_TAURI__
    const policy = resolveClientCreationActionPolicy({
      surface: 'electron',
      runtimeStatus: null
    })

    expect(policy['managed-browser']).toEqual({ state: 'enabled', provider: 'local-client' })
    expect(policy['mobile-emulator']).toEqual({ state: 'enabled', provider: 'local-client' })
  })

  it('carries disabled state and reasons into tab create menu search options', () => {
    const policy = resolveClientCreationActionPolicy({
      surface: 'tauri',
      runtimeStatus: null
    })
    const browserReason =
      policy['managed-browser'].state === 'disabled' ? policy['managed-browser'].reason : null
    const simulatorReason =
      policy['mobile-emulator'].state === 'disabled' ? policy['mobile-emulator'].reason : null

    const options = buildTabCreateMenuOptions({
      terminalOnly: false,
      hasNewBrowser: false,
      browserDisabledReason: browserReason,
      hasNewMarkdown: true,
      hasOpenMarkdown: true,
      hasSimulator: false,
      simulatorDisabledReason: simulatorReason,
      simulatorIsGoTo: false
    })

    const browserOption = options.find((entry) => entry.kind === 'new-browser')
    const simulatorOption = options.find((entry) => entry.kind === 'new-simulator')

    expect(browserOption?.disabled).toBe(true)
    expect(browserOption?.disabledReason).toBe(browserReason)
    expect(simulatorOption?.disabled).toBe(true)
    expect(simulatorOption?.disabledReason).toBe(simulatorReason)
  })
})
