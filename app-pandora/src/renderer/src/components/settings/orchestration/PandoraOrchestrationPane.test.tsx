// @vitest-environment happy-dom
import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { coreCallMock, isTauriRuntimeMock } = vi.hoisted(() => ({
  coreCallMock: vi.fn(),
  isTauriRuntimeMock: vi.fn(() => true)
}))

vi.mock('@/tauri/core/core-client', () => ({
  coreCall: coreCallMock,
  isTauriRuntime: isTauriRuntimeMock
}))

vi.mock('../section-layout/SearchableSetting', () => ({
  SearchableSetting: ({ children }: { children: React.ReactNode }) => <div>{children}</div>
}))

vi.mock('../section-layout/SettingsGroup', () => ({
  SettingsGroup: ({ children }: { children: React.ReactNode }) => <div>{children}</div>
}))

import {
  getOrchestrationSettingsSnapshot,
  ORCHESTRATION_AUTO_ALLOW_SUBAGENTS_KEY,
  ORCHESTRATION_ENABLED_KEY,
  resetOrchestrationSettingsCacheForTest,
  setOrchestrationAutoAllowSubagents,
  setOrchestrationEnabled
} from '@/tauri/orchestration/orchestration-settings'
import { OrchestrationPane } from './OrchestrationPane'

function renderPane() {
  return render(
    <OrchestrationPane
      hostScope={{ target: { kind: 'local' }, available: true }}
      settings={{} as never}
      updateSettings={vi.fn()}
    />
  )
}

describe('PandoraOrchestrationPane in Tauri', () => {
  beforeEach(() => {
    resetOrchestrationSettingsCacheForTest()
    coreCallMock.mockReset()
    coreCallMock.mockResolvedValue({ ok: true })
    isTauriRuntimeMock.mockReturnValue(true)
  })

  afterEach(() => {
    cleanup()
  })

  it('renders switch, hides Orca skill panel, and disables controls when mode is off', () => {
    const html = renderToStaticMarkup(
      <OrchestrationPane
        hostScope={{ target: { kind: 'local' }, available: true }}
        settings={{} as never}
        updateSettings={vi.fn()}
      />
    )
    expect(html).toContain('Orchestrator mode')
    expect(html).toContain('Sub-agents at once')
    expect(html).toContain('Sub-agents run without asking')
    expect(html).toContain('disabled=""')
    expect(html).not.toContain('Orchestration skill')
    expect(html).not.toContain('How to use it')

    renderPane()
    const autoAllowSwitch = screen.getByRole('switch', { name: 'Sub-agents run without asking' })
    expect((autoAllowSwitch as HTMLButtonElement).disabled).toBe(true)
  })

  it('enables controls when mode is on', async () => {
    await setOrchestrationEnabled(true)
    const html = renderToStaticMarkup(
      <OrchestrationPane
        hostScope={{ target: { kind: 'local' }, available: true }}
        settings={{} as never}
        updateSettings={vi.fn()}
      />
    )
    expect(html).toContain('Orchestrator mode')
    expect(html).toContain('Sub-agents at once')
    expect(html).toContain('Sub-agents run without asking')
    expect(html).not.toContain('disabled=""')
  })

  it('shows confirmation dialog when enabling mode with auto-allow off and keeps asking on cancel', async () => {
    renderPane()
    const modeSwitch = screen.getByRole('switch', { name: 'Orchestrator mode' })
    fireEvent.click(modeSwitch)

    expect(await screen.findByText('Let sub-agents run without asking?')).toBeTruthy()
    const keepAskingBtn = screen.getByRole('button', { name: 'Keep asking' })
    expect(document.activeElement).toBe(keepAskingBtn)

    fireEvent.click(keepAskingBtn)
    await waitFor(() => {
      expect(screen.queryByText('Let sub-agents run without asking?')).toBeNull()
    })

    expect(getOrchestrationSettingsSnapshot().enabled).toBe(true)
    expect(getOrchestrationSettingsSnapshot().autoAllowSubagents).toBe(false)
    expect(coreCallMock).toHaveBeenCalledWith('setting.set', {
      key: ORCHESTRATION_ENABLED_KEY,
      value: true
    })
    expect(coreCallMock).not.toHaveBeenCalledWith('setting.set', {
      key: ORCHESTRATION_AUTO_ALLOW_SUBAGENTS_KEY,
      value: true
    })
  })

  it('saves auto-allow true when user clicks Run without asking', async () => {
    renderPane()
    const modeSwitch = screen.getByRole('switch', { name: 'Orchestrator mode' })
    fireEvent.click(modeSwitch)

    const runBtn = await screen.findByRole('button', { name: 'Run without asking' })
    fireEvent.click(runBtn)

    await waitFor(() => {
      expect(screen.queryByText('Let sub-agents run without asking?')).toBeNull()
    })

    expect(getOrchestrationSettingsSnapshot().enabled).toBe(true)
    expect(getOrchestrationSettingsSnapshot().autoAllowSubagents).toBe(true)
    expect(coreCallMock).toHaveBeenCalledWith('setting.set', {
      key: ORCHESTRATION_AUTO_ALLOW_SUBAGENTS_KEY,
      value: true
    })
  })

  it('does not open confirmation dialog when auto-allow is already on', async () => {
    await setOrchestrationAutoAllowSubagents(true)
    coreCallMock.mockClear()

    renderPane()
    const modeSwitch = screen.getByRole('switch', { name: 'Orchestrator mode' })
    fireEvent.click(modeSwitch)

    expect(screen.queryByText('Let sub-agents run without asking?')).toBeNull()
    expect(getOrchestrationSettingsSnapshot().enabled).toBe(true)
    expect(getOrchestrationSettingsSnapshot().autoAllowSubagents).toBe(true)
  })
})
