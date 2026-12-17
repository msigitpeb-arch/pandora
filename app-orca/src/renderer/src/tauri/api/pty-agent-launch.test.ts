import { beforeEach, describe, expect, it, vi } from 'vitest'

const mockState = vi.hoisted(() => ({
  tauri: true,
  coreCall: vi.fn()
}))

vi.mock('../core/core-client', () => ({
  isTauriRuntime: () => mockState.tauri,
  coreCall: (...args: unknown[]) => mockState.coreCall(...args),
  onCoreEvent: () => () => {},
  onCoreReconnect: () => () => {}
}))

import { extractAgentLaunchOptions, launchAgentPane } from './pty-agent-launch'
import { createTauriPtyApi } from './pty-api'
import { resetWindowTabStartRegistry } from './pty-window-tab-registry'
import { createTauriRuntimeApi } from './runtime-api'

describe('pty-agent-launch routing', () => {
  beforeEach(() => {
    mockState.tauri = true
    mockState.coreCall.mockReset()
    resetWindowTabStartRegistry()
  })

  it('routes terminal-tui spawn options for claude without launchAgent to agent.start without pane.write', async () => {
    mockState.coreCall.mockImplementation(async (method: string) => {
      if (method === 'agent.start') return { pane_id: 41 }
      if (method === 'pane.attach') return { scrollback: '' }
      return { ok: true }
    })

    const api = createTauriPtyApi()
    const res = await api.spawn!({
      cols: 120,
      rows: 36,
      cwd: 'D:/repo/wt',
      command: "claude '--permission-mode' 'default'",
      startupCommandDelivery: 'fast',
      telemetry: {
        agent_kind: 'claude-code',
        launch_source: 'tab_bar_quick_launch',
        request_kind: 'new'
      }
    })

    expect(res).toEqual({ id: '41', launchAgent: 'claude' })
    expect(mockState.coreCall).toHaveBeenNthCalledWith(1, 'agent.start', {
      agent: 'claude',
      cwd: 'D:/repo/wt',
      cols: 120,
      rows: 36
    })
    expect(mockState.coreCall).toHaveBeenNthCalledWith(2, 'pane.attach', { id: 41 })
    expect(mockState.coreCall).not.toHaveBeenCalledWith('pane.spawn', expect.anything())
    expect(mockState.coreCall).not.toHaveBeenCalledWith('pane.write', expect.anything())
  })

  it('routes antigravity via agentLaunch to agy without pane.write', async () => {
    mockState.coreCall.mockImplementation(async (method: string) => {
      if (method === 'agent.start') return { pane_id: 52 }
      if (method === 'pane.attach') return { scrollback: '' }
      return { ok: true }
    })

    const api = createTauriPtyApi()
    const res = await api.spawn!({
      cols: 90,
      rows: 28,
      cwd: 'D:/repo/wt',
      command: 'agy --some-flag',
      agentLaunch: {
        launch: {
          agent: 'antigravity',
          target: { kind: 'existing', worktree: '1::D:/repo/wt' }
        }
      }
    })

    expect(res).toEqual({ id: '52', launchAgent: 'antigravity' })
    expect(mockState.coreCall).toHaveBeenCalledWith('agent.start', {
      agent: 'agy',
      cwd: 'D:/repo/wt',
      cols: 90,
      rows: 28
    })
    expect(mockState.coreCall).not.toHaveBeenCalledWith('pane.write', expect.anything())
  })

  it('routes claude command without launchAgent or telemetry to agent.start', async () => {
    mockState.coreCall.mockImplementation(async (method: string) => {
      if (method === 'agent.start') return { pane_id: 55 }
      if (method === 'pane.attach') return { scrollback: '' }
      return { ok: true }
    })

    const api = createTauriPtyApi()
    const res = await api.spawn!({
      cols: 100,
      rows: 30,
      cwd: 'D:/repo/wt',
      command: "claude '--permission-mode' 'default'"
    })

    expect(res).toEqual({ id: '55', launchAgent: 'claude' })
    expect(mockState.coreCall).toHaveBeenCalledWith('agent.start', {
      agent: 'claude',
      cwd: 'D:/repo/wt',
      cols: 100,
      rows: 30
    })
    expect(mockState.coreCall).not.toHaveBeenCalledWith('pane.write', expect.anything())
  })

  it('preserves launchAgent across runtime terminal.create and attachPane', async () => {
    mockState.coreCall.mockImplementation(async (method: string) => {
      if (method === 'agent.start') return { pane_id: 61 }
      if (method === 'pane.attach') return { scrollback: '' }
      return { ok: true }
    })

    const runtime = createTauriRuntimeApi()
    const pty = createTauriPtyApi()
    await runtime.call({
      method: 'terminal.create',
      params: {
        worktree: 'id:1::D:\\repo\\wt',
        tabId: 'tab-agent',
        leafId: 'leaf-agent',
        command: "claude '--permission-mode' 'default'",
        launchAgent: 'claude',
        telemetry: {
          agent_kind: 'claude-code',
          launch_source: 'tab_bar_quick_launch',
          request_kind: 'new'
        }
      }
    })

    const attached = await pty.attachPane!({
      worktreeId: '1::D:\\repo\\wt',
      tabId: 'tab-agent',
      leafId: 'leaf-agent',
      cols: 100,
      rows: 30
    })
    expect(attached).toEqual({ state: 'attached', terminal: { id: '61', launchAgent: 'claude' } })
    expect(mockState.coreCall).toHaveBeenCalledWith('agent.start', {
      agent: 'claude',
      cwd: 'D:\\repo\\wt',
      cols: 100,
      rows: 30
    })
    expect(mockState.coreCall).not.toHaveBeenCalledWith('pane.write', expect.anything())
  })

  it('keeps headless one-shot commands on normal shell spawn', async () => {
    mockState.coreCall.mockImplementation(async (method: string) => {
      if (method === 'pane.spawn') return { id: 70 }
      if (method === 'pane.attach') return { scrollback: '' }
      return { ok: true }
    })

    const api = createTauriPtyApi()
    const res = await api.spawn!({
      cols: 80,
      rows: 24,
      command: 'claude -p "summarize"'
    })

    expect(res).toEqual({ id: '70' })
    expect(mockState.coreCall).toHaveBeenCalledWith('pane.spawn', expect.anything())
    expect(mockState.coreCall).toHaveBeenCalledWith('pane.write', {
      id: 70,
      data: 'claude -p "summarize"\r'
    })
    expect(mockState.coreCall).not.toHaveBeenCalledWith('agent.start', expect.anything())
  })

  it('never sends bypass to agent.start even when permissionMode is full-access or opts.bypass is set', async () => {
    mockState.coreCall.mockImplementation(async (method: string) => {
      if (method === 'agent.start') return { pane_id: 75 }
      if (method === 'pane.attach') return { scrollback: '' }
      return { ok: true }
    })

    const spawnOpts = Object.assign(
      {
        cols: 100,
        rows: 30,
        cwd: 'D:/repo/wt',
        launchAgent: 'claude' as const,
        agentLaunch: {
          launch: {
            agent: 'claude' as const,
            target: { kind: 'existing' as const, worktree: '1::D:/repo/wt' },
            sessionOptions: { model: 'sonnet', effort: 'high', permissionMode: 'full-access' },
            chatOptions: { permissionMode: 'full-access' }
          }
        }
      },
      { bypass: true }
    )

    expect(extractAgentLaunchOptions(spawnOpts)).toEqual({ model: 'sonnet', effort: 'high' })

    const api = createTauriPtyApi()
    await api.spawn!(spawnOpts)

    const startParams = mockState.coreCall.mock.calls.find((c) => c[0] === 'agent.start')?.[1] as Record<
      string,
      unknown
    >
    expect(startParams).toEqual({
      agent: 'claude',
      cwd: 'D:/repo/wt',
      model: 'sonnet',
      effort: 'high',
      cols: 100,
      rows: 30
    })
    expect(startParams).not.toHaveProperty('bypass')
  })

  it('throws English error when launchAgentPane is called outside Tauri', async () => {
    mockState.tauri = false
    await expect(
      launchAgentPane({
        cols: 80,
        rows: 24,
        launchAgent: 'claude'
      })
    ).rejects.toThrow('Agent terminals are only available in the Pandora app.')
  })

  it('throws English error when launchAgent is not supported by Pandora core', async () => {
    await expect(
      launchAgentPane({
        cols: 80,
        rows: 24,
        launchAgent: 'claude-agent-teams'
      })
    ).rejects.toThrow('Agent "claude-agent-teams" is not supported by Pandora yet.')
  })
})
