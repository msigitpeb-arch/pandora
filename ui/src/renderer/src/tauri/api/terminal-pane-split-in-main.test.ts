import { beforeEach, describe, expect, it, vi } from 'vitest'

const mockState = vi.hoisted(() => ({
  tauri: true,
  callRuntimeRpc: vi.fn()
}))

vi.mock('@/tauri/core/core-client', () => ({
  isTauriRuntime: () => mockState.tauri
}))

vi.mock('@/runtime/rpc/calls/runtime-rpc-call', () => ({
  callRuntimeRpc: (...args: unknown[]) => mockState.callRuntimeRpc(...args)
}))

vi.mock('@/store/index', () => ({
  useAppStore: { getState: () => ({}) }
}))

vi.mock('@/lib/workspace/ownership/resolve-owner', () => ({
  runtimeEnvironmentIdUnlessTwin: () => null
}))

vi.mock('@/lib/pane-manager/pane-layout/mint-stable-pane-id', () => ({
  mintStablePaneId: () => 'new-leaf-1'
}))

vi.mock('@/runtime/workspace-layout/commands/layout-apply-send', () => ({
  refusalActsAsToday: () => false
}))

vi.mock('@/runtime/workspace-layout/intents/layout-owner-pane-intents', () => ({
  expectPaneToMountUnfocused: () => () => {}
}))

vi.mock('@/runtime/workspace-layout/server/server-layout-apply-routes', () => ({
  serverLayoutApplyRoute: () => null
}))

vi.mock('@/components/terminal-pane/layout/split/terminal-pane-split-completion', () => ({
  recordCreatedTerminalPaneSplit: vi.fn()
}))

import { splitPaneInMain } from '@/components/terminal-pane/layout/split/terminal-pane-split-in-main'

describe('splitPaneInMain', () => {
  beforeEach(() => {
    mockState.tauri = true
    mockState.callRuntimeRpc.mockReset()
    mockState.callRuntimeRpc.mockResolvedValue({})
  })

  it('returns false without calling callRuntimeRpc when running in Tauri', () => {
    const asToday = vi.fn()

    const handled = splitPaneInMain(
      {
        worktreeId: '1::D:/repo',
        tabId: 'tab-1',
        sourceLeafId: 'leaf-1',
        direction: 'vertical',
        inheritCwd: { fallback: 'D:/repo' }
      },
      asToday
    )

    expect(handled).toBe(false)
    expect(mockState.callRuntimeRpc).not.toHaveBeenCalled()
    expect(asToday).not.toHaveBeenCalled()
  })

  it('calls callRuntimeRpc and returns true when not in Tauri runtime', async () => {
    mockState.tauri = false
    const asToday = vi.fn()

    const handled = splitPaneInMain(
      {
        worktreeId: '1::D:/repo',
        tabId: 'tab-1',
        sourceLeafId: 'leaf-1',
        direction: 'horizontal',
        cwd: 'D:/repo'
      },
      asToday
    )

    expect(handled).toBe(true)
    await Promise.resolve()
    expect(mockState.callRuntimeRpc).toHaveBeenCalledWith(
      { kind: 'local' },
      'terminal.split',
      {
        pane: { worktreeId: '1::D:/repo', tabId: 'tab-1', leafId: 'leaf-1' },
        newLeafId: 'new-leaf-1',
        direction: 'horizontal',
        cwd: 'D:/repo'
      }
    )
  })
})
