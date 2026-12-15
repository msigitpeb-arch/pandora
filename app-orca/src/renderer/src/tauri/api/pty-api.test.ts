import { beforeEach, describe, expect, it, vi } from 'vitest'

const mockState = vi.hoisted(() => ({
  tauri: true,
  coreCall: vi.fn(),
  eventHandlers: new Map<string, Set<(data: Record<string, unknown>) => void>>(),
  reconnectHandlers: new Set<() => void>()
}))

vi.mock('../core/core-client', () => ({
  isTauriRuntime: () => mockState.tauri,
  coreCall: (...args: unknown[]) => mockState.coreCall(...args),
  onCoreEvent: (topic: string, cb: (data: Record<string, unknown>) => void) => {
    let set = mockState.eventHandlers.get(topic)
    if (!set) {
      set = new Set()
      mockState.eventHandlers.set(topic, set)
    }
    set.add(cb)
    return () => {
      set.delete(cb)
    }
  },
  onCoreReconnect: (cb: () => void) => {
    mockState.reconnectHandlers.add(cb)
    return () => {
      mockState.reconnectHandlers.delete(cb)
    }
  }
}))

import { createTauriPtyApi } from './pty-api'
import { resetWindowTabStartRegistry } from './pty-window-tab-registry'
import { createTauriRuntimeApi } from './runtime-api'

function toBase64(bytes: Uint8Array): string {
  let bin = ''
  for (const byte of bytes) {
    bin += String.fromCharCode(byte)
  }
  return btoa(bin)
}

function emitEvent(topic: string, data: Record<string, unknown>): void {
  const handlers = mockState.eventHandlers.get(topic)
  if (!handlers) return
  for (const cb of handlers) {
    cb(data)
  }
}

describe('pty-api', () => {
  beforeEach(() => {
    mockState.tauri = true
    mockState.coreCall.mockReset()
    mockState.eventHandlers.clear()
    mockState.reconnectHandlers.clear()
    resetWindowTabStartRegistry()
    Object.defineProperty(navigator, 'userAgent', {
      value: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
      configurable: true
    })
  })

  it('spawns new shell with powershell.exe, cwd, cols, rows and attaches', async () => {
    mockState.coreCall.mockImplementation(async (method: string) => {
      if (method === 'pane.spawn') return { id: 7 }
      if (method === 'pane.attach') return { scrollback: '' }
      return { ok: true }
    })

    const api = createTauriPtyApi()
    const res = await api.spawn!({
      cols: 120,
      rows: 40,
      cwd: 'D:/repo'
    })

    expect(res).toEqual({ id: '7' })
    expect(mockState.coreCall).toHaveBeenNthCalledWith(1, 'pane.spawn', {
      command: 'powershell.exe',
      args: [],
      cwd: 'D:/repo',
      cols: 120,
      rows: 40
    })
    expect(mockState.coreCall).toHaveBeenNthCalledWith(2, 'pane.attach', { id: 7 })
  })

  it('writes startup command with trailing carriage return', async () => {
    mockState.coreCall.mockImplementation(async (method: string) => {
      if (method === 'pane.spawn') return { id: 9 }
      if (method === 'pane.attach') return { scrollback: '' }
      return { ok: true }
    })

    const api = createTauriPtyApi()
    await api.spawn!({
      cols: 80,
      rows: 24,
      command: 'npm test'
    })

    expect(mockState.coreCall).toHaveBeenCalledWith('pane.write', {
      id: 9,
      data: 'npm test\r'
    })
  })

  it('reattaches via sessionId and returns decoded snapshot', async () => {
    const snapshotBytes = new TextEncoder().encode('hello 世界\r\n')
    mockState.coreCall.mockImplementation(async (method: string) => {
      if (method === 'pane.list') {
        return [
          {
            id: 42,
            command: 'powershell.exe',
            args: [],
            cwd: 'D:/work',
            cols: 100,
            rows: 30,
            status: 'running'
          }
        ]
      }
      if (method === 'pane.attach') {
        return { scrollback: toBase64(snapshotBytes) }
      }
      return { ok: true }
    })

    const api = createTauriPtyApi()
    const res = await api.spawn!({
      cols: 80,
      rows: 24,
      sessionId: '42'
    })

    expect(res).toEqual({
      id: '42',
      isReattach: true,
      snapshot: 'hello 世界\r\n',
      snapshotCols: 100,
      snapshotRows: 30
    })
    expect(mockState.coreCall).not.toHaveBeenCalledWith('pane.spawn', expect.anything())
  })

  it('decodes UTF-8 split across two pane_output chunks cleanly', () => {
    const api = createTauriPtyApi()
    const received: Array<{ id: string; data: string; seq?: number }> = []
    const unsub = api.onData!((ev) => received.push(ev))

    // "🚀" is 4 bytes in UTF-8: F0 9F 9A 80
    const full = new TextEncoder().encode('hi 🚀!')
    const chunk1 = full.slice(0, 5) // ends mid-emoji
    const chunk2 = full.slice(5)

    emitEvent('pane_output', { id: 3, data: toBase64(chunk1) })
    emitEvent('pane_output', { id: 3, data: toBase64(chunk2) })

    expect(received.map((r) => r.data).join('')).toBe('hi 🚀!')
    expect(received.map((r) => r.seq)).toEqual([1, 2])
    unsub()
  })

  it('forwards pane_exited to onExit and clears decoder state', () => {
    const api = createTauriPtyApi()
    const exits: Array<{ id: string; code: number }> = []
    const chunks: string[] = []
    api.onData!((ev) => chunks.push(ev.data))
    const unsub = api.onExit!((ev) => exits.push(ev))

    emitEvent('pane_exited', { id: 12, code: 130 })
    expect(exits).toEqual([{ id: '12', code: 130 }])

    // Subsequent chunk starts a fresh seq counter after exit cleanup
    const seqs: Array<number | undefined> = []
    api.onData!((ev) => seqs.push(ev.seq))
    emitEvent('pane_output', { id: 12, data: toBase64(new TextEncoder().encode('ok')) })
    expect(seqs).toEqual([1])
    unsub()
  })

  it('calls pane.remove for kill and pane.kill when replaced or keepHistory', async () => {
    mockState.coreCall.mockResolvedValue({ ok: true })
    const api = createTauriPtyApi()

    await api.kill!('5')
    expect(mockState.coreCall).toHaveBeenLastCalledWith('pane.remove', { id: 5 })

    await api.kill!('6', { replaced: true })
    expect(mockState.coreCall).toHaveBeenLastCalledWith('pane.kill', { id: 6 })

    await api.kill!('7', { keepHistory: true })
    expect(mockState.coreCall).toHaveBeenLastCalledWith('pane.kill', { id: 7 })
  })

  it('launches supported agent via agent.start without bypass and ignores renderer command', async () => {
    mockState.coreCall.mockImplementation(async (method: string) => {
      if (method === 'agent.start') return { pane_id: 33 }
      if (method === 'pane.attach') return { scrollback: '' }
      return { ok: true }
    })

    const api = createTauriPtyApi()
    const res = await api.spawn!({
      cols: 100,
      rows: 30,
      cwd: 'D:/repo',
      tabId: 'tab-a',
      leafId: 'leaf-a',
      launchAgent: 'claude',
      command: 'claude --dangerously-skip-permissions',
      startupCommandDelivery: 'shell-ready',
      trustWorktreeId: 'wt-1'
    })

    expect(res).toEqual({ id: '33', launchAgent: 'claude' })
    expect(mockState.coreCall).toHaveBeenNthCalledWith(1, 'agent.start', {
      agent: 'claude',
      cwd: 'D:/repo',
      cols: 100,
      rows: 30
    })
    expect(mockState.coreCall).toHaveBeenNthCalledWith(2, 'pane.attach', { id: 33 })
    const startParams = mockState.coreCall.mock.calls[0][1] as Record<string, unknown>
    expect(startParams).not.toHaveProperty('bypass')
    expect(startParams).not.toHaveProperty('command')
    expect(startParams).not.toHaveProperty('model')
    expect(startParams).not.toHaveProperty('effort')
  })

  it('rejects unsupported launchAgent with a clear error', async () => {
    const api = createTauriPtyApi()
    await expect(
      api.spawn!({
        cols: 80,
        rows: 24,
        launchAgent: 'aider'
      })
    ).rejects.toThrow('tidak didukung')
    expect(mockState.coreCall).not.toHaveBeenCalled()
  })

  it('reattaches active panes on core reconnect', async () => {
    mockState.coreCall.mockImplementation(async (method: string) => {
      if (method === 'pane.spawn') return { id: 15 }
      if (method === 'pane.attach') return { scrollback: '' }
      return { ok: true }
    })

    const api = createTauriPtyApi()
    await api.spawn!({ cols: 80, rows: 24 })
    mockState.coreCall.mockClear()

    for (const cb of mockState.reconnectHandlers) {
      cb()
    }
    expect(mockState.coreCall).toHaveBeenCalledWith('pane.attach', { id: 15 })
  })

  it('handles non-Tauri runtime safely', async () => {
    mockState.tauri = false
    const api = createTauriPtyApi()

    await expect(api.spawn!({ cols: 80, rows: 24 })).rejects.toThrow('Tauri')
    expect(await api.writeAccepted!('1', 'ls', 'driving')).toBe(false)
    expect(await api.listSessions!()).toEqual([])
    expect(await api.hasPty!('1')).toBe(false)
    const unsubData = api.onData!(() => {})
    const unsubExit = api.onExit!(() => {})
    unsubData()
    unsubExit()
    expect(mockState.coreCall).not.toHaveBeenCalled()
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

  it('ignores no such pane on write/resize, marks pane exited, and logs other errors', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    mockState.coreCall.mockRejectedValue(new Error('no such pane: 3'))

    const api = createTauriPtyApi()
    api.write!('3', 'a', 'driving')
    await Promise.resolve()
    api.resize!('3', 80, 24)
    await Promise.resolve()

    expect(errorSpy).not.toHaveBeenCalled()
    expect(mockState.coreCall).toHaveBeenCalledTimes(1)

    mockState.coreCall.mockClear()
    api.write!('3', 'b', 'driving')
    api.resize!('3', 90, 30)
    expect(await api.writeAccepted!('3', 'c', 'driving')).toBe(false)
    expect(mockState.coreCall).not.toHaveBeenCalled()

    mockState.coreCall.mockRejectedValueOnce(new Error('broken pipe'))
    api.write!('4', 'x', 'driving')
    await Promise.resolve()
    mockState.coreCall.mockRejectedValueOnce(new Error('resize failed'))
    api.resize!('4', 80, 24)
    await Promise.resolve()

    expect(errorSpy).toHaveBeenCalledTimes(2)
    errorSpy.mockRestore()
  })

  it('skips write and resize after pane_exited event', async () => {
    const api = createTauriPtyApi()
    const unsub = api.onExit!(() => {})
    emitEvent('pane_exited', { id: 8, code: 0 })

    api.write!('8', 'ls\r', 'driving')
    api.resize!('8', 100, 40)
    expect(await api.writeAccepted!('8', 'ls\r', 'driving')).toBe(false)
    expect(mockState.coreCall).not.toHaveBeenCalled()
    unsub()
  })
})
