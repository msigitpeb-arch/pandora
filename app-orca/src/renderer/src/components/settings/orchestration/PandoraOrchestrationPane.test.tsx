import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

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
  resetOrchestrationSettingsCacheForTest,
  setOrchestrationEnabled
} from '@/tauri/orchestration/orchestration-settings'
import { OrchestrationPane } from './OrchestrationPane'

describe('PandoraOrchestrationPane in Tauri', () => {
  beforeEach(() => {
    resetOrchestrationSettingsCacheForTest()
    coreCallMock.mockReset()
    coreCallMock.mockResolvedValue({ ok: true })
    isTauriRuntimeMock.mockReturnValue(true)
  })

  it('renders switch, hides Orca skill panel, and disables number input when mode is off', () => {
    const html = renderToStaticMarkup(
      <OrchestrationPane
        hostScope={{ target: { kind: 'local' }, available: true }}
        settings={{} as never}
        updateSettings={vi.fn()}
      />
    )
    expect(html).toContain('Orchestrator mode')
    expect(html).toContain('Sub-agents at once')
    expect(html).toContain('disabled=""')
    expect(html).not.toContain('Orchestration skill')
    expect(html).not.toContain('How to use it')
  })

  it('enables number input when mode is on', async () => {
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
    expect(html).not.toContain('disabled=""')
  })
})
