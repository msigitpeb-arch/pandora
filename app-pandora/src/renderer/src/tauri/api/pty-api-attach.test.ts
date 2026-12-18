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

import { createTauriPtyApi } from './pty-api'
import { resetWindowTabStartRegistry } from './pty-window-tab-registry'
import { createTauriRuntimeApi } from './runtime-api'

describe('pty-api attachPane', () => {
  beforeEach(() => {
    mockState.tauri = true
    mockState.coreCall.mockReset()
    resetWindowTabStartRegistry()
    Object.defineProperty(navigator, 'userAgent', {
      value: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
      configurable: true
    })
  })

  it('spawns via attachPane using pending terminal.create options and reattaches or reports exited', async () => {
    let running = true
    mockState.coreCall.mockImplementation(async (method: string) => {
      if (method === 'pane.spawn') return { id: 21 }
      if (method === 'pane.attach') return { scrollback: '' }
      if (method === 'pane.list') {
        return [
          {
            id: 21,
            command: 'powershell.exe',
            args: [],
            cwd: 'D:\\repo\\wt',
            cols: 120,
            rows: 30,
            status: running ? 'running' : { exited: { code: 0 } }
          }
        ]
      }
      return { ok: true }
    })

    const runtime = createTauriRuntimeApi()
    const pty = createTauriPtyApi()

    const created = await runtime.call({
      method: 'terminal.create',
      params: {
        worktree: 'id:r1::D:\\repo\\wt',
        tabId: 'tab-1',
        leafId: 'leaf-1',
        shell: 'powershell.exe'
      }
    })
    expect(created.ok).toBe(true)

    const attached = await pty.attachPane!({
      worktreeId: 'r1::D:\\repo\\wt',
      tabId: 'tab-1',
      leafId: 'leaf-1',
      cols: 120,
      rows: 30
    })
    expect(attached).toEqual({ state: 'attached', terminal: { id: '21' } })
    expect(mockState.coreCall).toHaveBeenCalledWith('pane.spawn', {
      command: 'powershell.exe',
      args: [],
      cwd: 'D:\\repo\\wt',
      cols: 120,
      rows: 30
    })

    const reattached = await pty.attachPane!({
      worktreeId: 'r1::D:\\repo\\wt',
      tabId: 'tab-1',
      leafId: 'leaf-1',
      cols: 120,
      rows: 30
    })
    expect(reattached.state).toBe('attached')

    running = false
    const exited = await pty.attachPane!({
      worktreeId: 'r1::D:\\repo\\wt',
      tabId: 'tab-1',
      leafId: 'leaf-1',
      cols: 120,
      rows: 30
    })
    expect(exited).toEqual({ state: 'exited' })
    expect(await pty.declarePendingPaneSerializer!('tab-1:leaf-1')).toBe(0)
  })

  it('deduplicates concurrent attachPane calls for the same paneKey into one pane.spawn', async () => {
    let resolveSpawn!: (value: { id: number }) => void
    mockState.coreCall.mockImplementation((method: string) => {
      if (method === 'pane.spawn') {
        return new Promise<{ id: number }>((resolve) => {
          resolveSpawn = resolve
        })
      }
      if (method === 'pane.attach') return Promise.resolve({ scrollback: '' })
      return Promise.resolve({ ok: true })
    })

    const pty = createTauriPtyApi()
    const first = pty.attachPane!({
      worktreeId: 'r1::D:\\repo\\wt',
      tabId: 'tab-dup',
      leafId: 'leaf-dup',
      cols: 120,
      rows: 30
    })
    const second = pty.attachPane!({
      worktreeId: 'r1::D:\\repo\\wt',
      tabId: 'tab-dup',
      leafId: 'leaf-dup',
      cols: 120,
      rows: 30
    })

    resolveSpawn({ id: 55 })
    const [r1, r2] = await Promise.all([first, second])

    expect(r1).toEqual({ state: 'attached', terminal: { id: '55' } })
    expect(r2).toEqual({ state: 'attached', terminal: { id: '55' } })
    const spawnCalls = mockState.coreCall.mock.calls.filter(([method]) => method === 'pane.spawn')
    expect(spawnCalls).toHaveLength(1)
  })

  it('strips #orch-N suffix from worktreeId when spawning without pending start', async () => {
    mockState.coreCall.mockImplementation(async (method: string) => {
      if (method === 'pane.spawn') return { id: 77 }
      if (method === 'pane.attach') return { scrollback: '' }
      return { ok: true }
    })

    const pty = createTauriPtyApi()
    const attached = await pty.attachPane!({
      worktreeId: '5::D:\\x\\Dimo#orch-2',
      tabId: 'tab-orch-2',
      leafId: 'leaf-orch-2',
      cols: 120,
      rows: 30
    })

    expect(attached).toEqual({ state: 'attached', terminal: { id: '77' } })
    expect(mockState.coreCall).toHaveBeenCalledWith('pane.spawn', {
      command: 'powershell.exe',
      args: [],
      cwd: 'D:\\x\\Dimo',
      cols: 120,
      rows: 30
    })
  })
})
