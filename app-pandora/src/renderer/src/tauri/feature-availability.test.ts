import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it } from 'vitest'
import { buildSettingsNavigationMetadata } from '@/components/settings/navigation/build-settings-navigation-metadata'
import { PandoraUnavailableNotice } from './PandoraUnavailableNotice'
import {
  getPandoraUnavailableFeature,
  isPandoraTauriRuntime,
  isPandoraUnavailableFeature,
  listPandoraUnavailableFeatures,
  PANDORA_COMING_SOON_BADGE,
  PANDORA_UNAVAILABLE_FEATURE_IDS,
  PANDORA_UNAVAILABLE_TITLE,
  pandoraUnavailableReason
} from './feature-availability'

const EXPECTED_IDS = [
  'bots',
  'plugins',
  'browser',
  'ssh',
  'servers',
  'mobile-emulator',
  'mobile',
  'virtual-machines',
  'integrations',
  'tasks',
  'linear',
  'hosted-review',
  'accounts',
  'orca-account',
  'computer-use'
] as const

const POLICY_IDS = new Set(['accounts', 'orca-account'])
const tauriGlobal = globalThis as { __PANDORA_TAURI__?: boolean }

describe('tauri/feature-availability', () => {
  const originalFlag = tauriGlobal.__PANDORA_TAURI__

  afterEach(() => {
    if (originalFlag === undefined) {
      delete tauriGlobal.__PANDORA_TAURI__
    } else {
      tauriGlobal.__PANDORA_TAURI__ = originalFlag
    }
  })

  it('reports all features available when not running in Pandora Tauri', () => {
    delete tauriGlobal.__PANDORA_TAURI__
    expect(isPandoraTauriRuntime()).toBe(false)
    expect(listPandoraUnavailableFeatures()).toEqual([])
    for (const id of EXPECTED_IDS) {
      expect(isPandoraUnavailableFeature(id)).toBe(false)
      expect(pandoraUnavailableReason(id)).toBeNull()
    }
  })

  it('distinguishes coming-soon features from policy-disabled features with clean copy', () => {
    tauriGlobal.__PANDORA_TAURI__ = true
    expect(isPandoraTauriRuntime()).toBe(true)
    expect(PANDORA_UNAVAILABLE_FEATURE_IDS).toEqual(EXPECTED_IDS)

    const items = listPandoraUnavailableFeatures()
    expect(items).toHaveLength(EXPECTED_IDS.length)

    for (const item of items) {
      expect(isPandoraUnavailableFeature(item.id)).toBe(true)
      expect(pandoraUnavailableReason(item.id)).toBe(item.description)
      expect(item.description.length).toBeGreaterThan(10)
      expect(item.description).not.toMatch(/\borca\b/i)
      expect(item.description).not.toContain('!')
      if (POLICY_IDS.has(item.id)) {
        expect(item.kind).toBe('policy')
        expect(item.badge).toBeNull()
        expect(item.settingsDescription).toBeNull()
      } else {
        expect(item.kind).toBe('coming-soon')
        expect(item.title).toBe(PANDORA_UNAVAILABLE_TITLE)
        expect(item.badge).toBe(PANDORA_COMING_SOON_BADGE)
      }
      if (item.settingsTitle) {
        expect(item.settingsTitle).not.toMatch(/\borca\b/i)
      }
      if (item.settingsDescription) {
        expect(item.settingsDescription).not.toMatch(/\borca\b/i)
      }
    }
  })

  it('keeps core available sections enabled in Tauri', () => {
    tauriGlobal.__PANDORA_TAURI__ = true
    for (const id of ['general', 'terminal', 'agents', 'appearance', 'shortcuts']) {
      expect(isPandoraUnavailableFeature(id)).toBe(false)
      expect(pandoraUnavailableReason(id)).toBeNull()
      expect(getPandoraUnavailableFeature(id)).toBeNull()
    }
  })

  it('uses policy copy without Coming soon badge for accounts and orca-account', () => {
    tauriGlobal.__PANDORA_TAURI__ = true
    const accounts = getPandoraUnavailableFeature('accounts')
    expect(accounts?.kind).toBe('policy')
    expect(accounts?.title).toBe('Signed in through official CLIs')
    expect(accounts?.description).toBe(
      'Pandora runs the official CLIs and never stores provider logins. Sign in with claude, codex, agy, or gemini in a terminal.'
    )
    expect(accounts?.badge).toBeNull()

    const orcaAccount = getPandoraUnavailableFeature('orca-account')
    expect(orcaAccount?.kind).toBe('policy')
    expect(orcaAccount?.settingsTitle).toBe('Pandora Account')
    expect(orcaAccount?.description).toBe(
      'Pandora has no cloud account. Everything runs on this computer.'
    )
    expect(orcaAccount?.badge).toBeNull()
  })

  it('renders a single block without Managed accounts for accounts settings notice', () => {
    tauriGlobal.__PANDORA_TAURI__ = true
    const accounts = getPandoraUnavailableFeature('accounts')!
    const html = renderToStaticMarkup(
      React.createElement(PandoraUnavailableNotice, { feature: accounts, variant: 'settings' })
    )
    expect(html).toContain('Signed in through official CLIs')
    expect(html).toContain(
      'Pandora runs the official CLIs and never stores provider logins. Sign in with claude, codex, agy, or gemini in a terminal.'
    )
    expect(html).not.toContain('Not available in Pandora yet')
    expect(html).not.toContain('Managed accounts')
    expect(html).not.toContain('Official CLIs manage their own logins')
  })

  it('omits Coming soon badge in navigation metadata for policy sections only', () => {
    tauriGlobal.__PANDORA_TAURI__ = true
    const sections = buildSettingsNavigationMetadata({
      isMac: false,
      isWindows: true,
      isWebClient: false,
      repos: []
    })
    const byId = new Map(sections.map((section) => [section.id, section]))
    expect(byId.get('accounts')?.badge).toBeUndefined()
    expect(byId.get('accounts')?.badgeVariant).toBeUndefined()
    expect(byId.get('orca-account')?.title).toBe('Pandora Account')
    expect(byId.get('orca-account')?.badge).toBeUndefined()
    expect(byId.get('orca-account')?.badgeVariant).toBeUndefined()
    expect(byId.get('ssh')?.badge).toBe(PANDORA_COMING_SOON_BADGE)
    expect(byId.get('ssh')?.badgeVariant).toBe('comingSoon')
    expect(byId.get('plugins')?.badge).toBe(PANDORA_COMING_SOON_BADGE)
    expect(byId.get('bots')?.badge).toBe(PANDORA_COMING_SOON_BADGE)
  })
})
