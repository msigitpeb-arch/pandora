// @vitest-environment happy-dom
import React from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { resetContextualToursAndTipsMock, toastSuccessMock } = vi.hoisted(() => ({
  resetContextualToursAndTipsMock: vi.fn(),
  toastSuccessMock: vi.fn()
}))

vi.mock('sonner', () => ({
  toast: { success: toastSuccessMock }
}))

vi.mock('@/store/actions', () => ({
  appStoreActions: {
    resetContextualToursAndTips: resetContextualToursAndTipsMock
  }
}))

vi.mock('../section-layout/SearchableSetting', () => ({
  SearchableSetting: ({ children }: { children: React.ReactNode }) => <div>{children}</div>
}))

vi.mock('../section-layout/SettingsGroup', () => ({
  SettingsGroup: ({ children }: { children: React.ReactNode }) => <div>{children}</div>
}))

import { createUiTourActions } from '@/store/slices/ui/ui-slice-tour-actions'
import { matchesSettingsSearch } from '../search/settings-search'
import { getGeneralPaneSearchEntries, getGeneralTipsSearchEntry } from './general-search'
import { GeneralTipsResetSection } from './GeneralTipsResetSection'

describe('GeneralTipsResetSection', () => {
  beforeEach(() => {
    resetContextualToursAndTipsMock.mockReset()
    toastSuccessMock.mockReset()
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('renders Show tips again row and resets tips on click', () => {
    render(<GeneralTipsResetSection />)

    expect(screen.getByText('Show tips again')).toBeTruthy()
    const button = screen.getByRole('button', { name: 'Reset tips' })
    fireEvent.click(button)

    expect(resetContextualToursAndTipsMock).toHaveBeenCalledTimes(1)
    expect(toastSuccessMock).toHaveBeenCalledWith('Tips will show again.')
    expect(screen.getByRole('status').textContent).toBe('Tips will show again.')
  })

  it('clears seen tour and tip ids in store action', () => {
    const uiSetMock = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(window, 'api', {
      configurable: true,
      value: { ui: { set: uiSetMock } }
    })

    let state = {
      contextualToursSeenIds: ['settings-intro', 'agents-setup'],
      contextualToursStartedThisSession: ['settings-intro'],
      featureTipsSeenIds: ['chat-ui-here']
    } as Record<string, unknown>

    const actions = createUiTourActions(
      ((updater: unknown) => {
        const patch = typeof updater === 'function' ? updater(state) : updater
        state = { ...state, ...patch }
      }) as never,
      (() => state) as never
    )

    actions.resetContextualToursAndTips?.()

    expect(state.contextualToursSeenIds).toEqual([])
    expect(state.contextualToursStartedThisSession).toEqual([])
    expect(state.featureTipsSeenIds).toEqual([])
    expect(uiSetMock).toHaveBeenCalledWith({
      contextualToursSeenIds: [],
      featureTipsSeenIds: []
    })
  })

  it('registers search keywords for general settings search', () => {
    const entry = getGeneralTipsSearchEntry()
    expect(matchesSettingsSearch('tips', [entry])).toBe(true)
    expect(matchesSettingsSearch('reset', [entry])).toBe(true)
    expect(matchesSettingsSearch('tours', getGeneralPaneSearchEntries())).toBe(true)
  })
})
