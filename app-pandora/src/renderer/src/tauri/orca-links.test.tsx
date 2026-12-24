import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ThemeLookCarousel } from '@/components/onboarding/ThemeLookCarousel'
import { getPrivacyPaneSearchEntries } from '@/components/settings/privacy/privacy-search'
import { getTerminalPaneSearchEntries } from '@/components/settings/terminal/terminal-search'
import { TerminalErrorIssueLink } from '@/components/terminal-pane/errors/TerminalErrorIssueLink'

afterEach(() => vi.unstubAllGlobals())

describe('tauri/orca-links', () => {
  it('renders an issue button without stablyai/orca in Pandora and an anchor outside', () => {
    const upstreamHtml = renderToStaticMarkup(
      React.createElement(TerminalErrorIssueLink, { errorText: 'spawn failed' })
    )
    expect(upstreamHtml).toContain('stablyai/orca')
    expect(upstreamHtml).toContain('<a ')

    vi.stubGlobal('__PANDORA_TAURI__', true)
    const pandoraHtml = renderToStaticMarkup(
      React.createElement(TerminalErrorIssueLink, { errorText: 'spawn failed' })
    )
    expect(pandoraHtml).not.toContain('stablyai/orca')
    expect(pandoraHtml).toContain('<button ')
    expect(pandoraHtml).toContain('file an issue')
  })

  it('hides the Browse plugins card in ThemeLookCarousel in Pandora only', () => {
    const props = {
      looks: [],
      selectedId: null,
      onPick: () => {},
      ariaLabel: 'Themes',
      header: null
    }

    const upstreamHtml = renderToStaticMarkup(React.createElement(ThemeLookCarousel, props))
    expect(upstreamHtml).toContain('Browse plugins')

    vi.stubGlobal('__PANDORA_TAURI__', true)
    const pandoraHtml = renderToStaticMarkup(React.createElement(ThemeLookCarousel, props))
    expect(pandoraHtml).not.toContain('Browse plugins')
  })

  it('returns two fewer privacy search entries in Pandora', () => {
    const upstream = getPrivacyPaneSearchEntries()
    vi.stubGlobal('__PANDORA_TAURI__', true)
    const pandora = getPrivacyPaneSearchEntries()
    expect(pandora).toHaveLength(upstream.length - 2)
    expect(pandora.some((entry) => entry.title === 'Share anonymous usage data')).toBe(false)
    expect(pandora.some((entry) => entry.title === 'Telemetry environment variables')).toBe(false)
  })

  it('omits the Windows administrator search entry in Pandora and includes it outside', () => {
    const platform = { isWindows: true, isMac: false }
    const upstream = getTerminalPaneSearchEntries(platform)
    expect(upstream.some((entry) => entry.title === 'Administrator mode')).toBe(true)

    vi.stubGlobal('__PANDORA_TAURI__', true)
    const pandora = getTerminalPaneSearchEntries(platform)
    expect(pandora.some((entry) => entry.title === 'Administrator mode')).toBe(false)
  })
})
