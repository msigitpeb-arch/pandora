// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getDefaultSettings } from '../../../../../shared/orca-profiles/constants'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'

const mockState = vi.hoisted(() => ({
  tauri: true,
  dataDir: 'C:\\Users\\alice\\AppData\\Local\\pandora',
  coreCall: vi.fn()
}))

vi.mock('@/tauri/core/core-client', () => ({
  isTauriRuntime: () => mockState.tauri,
  coreCall: (...args: unknown[]) => mockState.coreCall(...args),
  onCoreEvent: () => () => {},
  onCoreReconnect: () => () => {}
}))

vi.mock('../../sidebar/worktree-list/controls/use-sidebar-host-scope-options', () => ({
  useSidebarHostScopeOptions: () => ({
    hostOptions: [{ id: 'local', label: 'Local' }]
  })
}))

vi.mock('../host-scope/use-host-setting', () => ({
  useHostSetting: () => ({
    setting: { state: 'ready', value: false },
    update: vi.fn()
  }),
  useSettingsHostLabel: () => 'Local',
  getHostSettingUnsupportedNote: () => '',
  getHostSettingUpdateFailedMessage: () => ''
}))

vi.mock('../section-layout/SearchableSetting', () => ({
  SearchableSetting: ({ children }: { children: React.ReactNode }) => <div>{children}</div>
}))

import { GeneralWorkspaceSettingsSection } from './GeneralWorkspaceSettingsSection'
import { WorkspaceDirectorySetting } from './WorkspaceDirectorySetting'

function makeSettings(overrides: Partial<GlobalSettings> = {}): GlobalSettings {
  return {
    ...getDefaultSettings('~'),
    ...overrides
  }
}

describe('WorkspaceDirectorySetting', () => {
  beforeEach(() => {
    mockState.tauri = true
    mockState.dataDir = 'C:\\Users\\alice\\AppData\\Local\\pandora'
    mockState.coreCall.mockReset()
    mockState.coreCall.mockImplementation(async (method: string) => {
      if (method === 'status') {
        return { data_dir: mockState.dataDir }
      }
      return null
    })
  })

  afterEach(() => {
    cleanup()
  })

  it('shows read-only <data_dir>/worktrees in Tauri without orca text or Browse button', async () => {
    const settings = makeSettings({ workspaceDir: '~/orca/workspaces' })
    const { container } = render(
      <WorkspaceDirectorySetting settings={settings} updateSettings={vi.fn()} />
    )

    const input = screen.getByLabelText('Workspace directory') as HTMLInputElement
    expect(input).toBeDisabled()

    await waitFor(() => {
      expect(input.value).toBe('C:\\Users\\alice\\AppData\\Local\\pandora\\worktrees')
    })

    expect(mockState.coreCall).toHaveBeenCalledWith('status', {})
    expect(screen.queryByRole('button', { name: /Browse/i })).toBeNull()
    expect(
      screen.getByText(
        "Pandora keeps workspaces in its data folder. Changing this location isn't supported yet."
      )
    ).toBeInTheDocument()
    expect(container.textContent?.toLowerCase()).not.toContain('orca')
  })

  it('hides Folder per project toggle in Tauri', async () => {
    const settings = makeSettings({ workspaceDir: '~/orca/workspaces' })
    const { container } = render(
      <GeneralWorkspaceSettingsSection
        page="folder"
        openInDraft={{} as never}
        settings={settings}
        updateSettings={vi.fn()}
      />
    )

    await waitFor(() => {
      const input = screen.getByLabelText('Workspace directory') as HTMLInputElement
      expect(input.value).toBe('C:\\Users\\alice\\AppData\\Local\\pandora\\worktrees')
    })

    expect(screen.queryByText('Folder per project')).toBeNull()
    expect(container.textContent?.toLowerCase()).not.toContain('orca')
  })

  it('keeps non-Tauri WorkspaceDirectorySetting editable with Browse button', () => {
    mockState.tauri = false
    const settings = makeSettings({ workspaceDir: '~/orca/workspaces' })
    render(<WorkspaceDirectorySetting settings={settings} updateSettings={vi.fn()} />)

    const input = screen.getByLabelText('Workspace directory') as HTMLInputElement
    expect(input).not.toBeDisabled()
    expect(input.value).toBe('~/orca/workspaces')
    expect(screen.getByRole('button', { name: /Browse/i })).toBeInTheDocument()
  })
})
