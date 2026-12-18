// @vitest-environment happy-dom

import { cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store'
import type { WindowsTerminalCapabilities } from '@/runtime/hosts/capabilities/windows-terminal-capabilities'
import { useTabBarCreateMenuController } from './use-tab-bar-create-menu-controller'

const windowsTerminalCapabilities: WindowsTerminalCapabilities = {
  wslAvailable: false,
  wslDistros: [],
  pwshAvailable: true,
  gitBashAvailable: false,
  hostPlatform: 'win32',
  isLoading: false
}

function preloadApi() {
  const inert: ProxyHandler<object> = {
    get: (target, key) =>
      key === 'then' ? undefined : (Reflect.get(target, key) ?? new Proxy(async () => [], inert))
  }
  return new Proxy(
    {
      preflight: new Proxy({ detectAgents: vi.fn(async () => ['codex', 'claude']) }, inert)
    },
    inert
  )
}

beforeEach(() => {
  useAppStore.setState(useAppStore.getInitialState(), true)
  ;(window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {}
  vi.stubGlobal('api', preloadApi())
  useAppStore.setState({ detectedAgentIds: ['codex', 'claude'] })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  delete (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__
})

it('shows codex and claude in the tab bar "+" menu for #orch-N workspaces in Tauri', async () => {
  const { result } = renderHook(() =>
    useTabBarCreateMenuController({
      worktreeId: '5::D:\\x\\Dimo#orch-2',
      resolvedGroupId: 'group-1',
      newTabMenuOpen: true,
      terminalOnly: false,
      mobileEmulatorEnabled: false,
      managedBrowserCreationEnabled: false,
      mobileEmulatorCreationEnabled: false,
      workspaceHasSimulatorTab: false,
      showWindowsShellMenu: false,
      projectRuntimeShellMenuMode: null,
      defaultWindowsShell: 'powershell.exe',
      defaultWindowsPowerShellImplementation: 'auto',
      windowsTerminalCapabilities,
      onNewTerminalTab: () => {},
      onNewBrowserTab: () => {},
      queueNewActiveTerminalFocusAfterNewTabMenuClose: () => {},
      queueTerminalTabFocusAfterNewTabMenuClose: () => {},
      queueFocusAfterNewTabMenuClose: () => {}
    })
  )

  await waitFor(() => expect(result.current.agentMenu.state).toBe('settled'))
  const model = result.current.agentMenu
  if (model.state !== 'settled') {
    throw new Error('Expected settled agent menu')
  }
  expect(model.detection.detectedIds).toEqual(['codex', 'claude'])
  expect(model.rows.map((row) => row.agent)).toEqual(expect.arrayContaining(['codex', 'claude']))
})
