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

import { resolveTerminalProcessExitRestartStartup } from '../../components/terminal-pane/process-exit/terminal-process-exit-restart'
import { createTauriAgentStatusApi } from './agent-status-api'
import { createTauriPtyApi } from './pty-api'
import { buildRestartAgentLaunch, INFO_AGENT_RESUMED, INFO_SHELL_RESTARTED } from './pty-recovery'
import { getBoundPanePtyId, getPaneKeyByPtyId, resetWindowTabStartRegistry } from './pty-window-tab-registry'
import { createTauriRuntimeApi } from './runtime-api'

function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin)
}

function emitEvent(topic: string, data: Record<string, unknown>): void {
  const handlers = mockState.eventHandlers.get(topic)
  if (!handlers) return
  for (const cb of handlers) cb(data)
}

async function triggerReconnectAndFlush(): Promise<void> {
  for (const cb of mockState.reconnectHandlers) cb()
  for (let i = 0; i < 6; i += 1) {
    await Promise.resolve()
  }
}

function findAgentStartParams(): Record<string, unknown> {
  return mockState.coreCall.mock.calls.find((c) => c[0] === 'agent.start')?.[1] as Record<string, unknown>
}

function fullAccessLaunch(sessionOptions: Record<string, string>) {
  return {
    launch: {
      agent: 'claude' as const,
      target: { kind: 'existing' as const, worktree: 'wt-1' },
      sessionOptions: { ...sessionOptions, permissionMode: 'full-access' },
      chatOptions: { permissionMode: 'full-access' }
    }
  }
}

describe('pty-recovery', () => {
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

  it('resumes agent pane with resume:last on reconnect failure and rebinds stream, write, resize, and agent status', async () => {
    let nextPaneId = 10
    let reattachDead = false
    mockState.coreCall.mockImplementation(async (method: string, params: Record<string, unknown>) => {
      if (method === 'agent.start') {
        nextPaneId += 1
        return { pane_id: nextPaneId, resumed: params.resume === 'last' }
      }
      if (method === 'pane.attach') {
        if (reattachDead && params.id === 11) {
          throw new Error('no such pane: 11')
        }
        return { scrollback: '' }
      }
      return { ok: true }
    })

    const api = createTauriPtyApi()
    const statusApi = createTauriAgentStatusApi()
    const dataEvents: Array<{ id: string; data: string }> = []
    const statusEvents: Array<{ paneKey?: string; state: string }> = []
    api.onData!((ev) => dataEvents.push({ id: ev.id, data: ev.data }))
    statusApi.onSet!((ev) => statusEvents.push({ paneKey: ev.paneKey, state: ev.state }))

    const spawned = await api.spawn!({
      cols: 100,
      rows: 30,
      cwd: 'D:/work/repo',
      tabId: 'tab-1',
      leafId: 'leaf-1',
      launchAgent: 'claude',
      agentLaunch: {
        launch: {
          agent: 'claude',
          target: { kind: 'existing', worktree: 'wt-1' },
          sessionOptions: { model: 'opus', effort: 'high' }
        }
      }
    })
    expect(spawned.id).toBe('11')
    expect(getBoundPanePtyId('tab-1:leaf-1')).toBe('11')

    reattachDead = true
    mockState.coreCall.mockClear()
    await triggerReconnectAndFlush()

    expect(mockState.coreCall).toHaveBeenCalledWith('pane.attach', { id: 11 })
    expect(mockState.coreCall).toHaveBeenCalledWith('agent.start', {
      agent: 'claude',
      cwd: 'D:/work/repo',
      model: 'opus',
      effort: 'high',
      resume: 'last',
      cols: 100,
      rows: 30
    })
    const resumeParams = mockState.coreCall.mock.calls.find((c) => c[0] === 'agent.start')?.[1] as Record<string, unknown>
    expect(resumeParams).not.toHaveProperty('bypass')
    expect(mockState.coreCall).toHaveBeenCalledWith('pane.attach', { id: 12 })

    expect(getBoundPanePtyId('tab-1:leaf-1')).toBe('12')
    expect(getPaneKeyByPtyId('12')).toBe('tab-1:leaf-1')
    expect(dataEvents).toContainEqual({ id: '11', data: INFO_AGENT_RESUMED })

    api.write!('11', 'hello', 'driving')
    api.resize!('11', 120, 40)
    await Promise.resolve()
    expect(mockState.coreCall).toHaveBeenCalledWith('pane.write', { id: 12, data: 'hello' })
    expect(mockState.coreCall).toHaveBeenCalledWith('pane.resize', { id: 12, cols: 120, rows: 40 })

    emitEvent('pane_output', { id: 12, data: toBase64('resumed-ok') })
    expect(dataEvents).toContainEqual({ id: '11', data: 'resumed-ok' })

    emitEvent('status_changed', { pane_id: 12, agent: 'claude', state: 'working' })
    expect(statusEvents).toContainEqual({ paneKey: 'tab-1:leaf-1', state: 'working' })
  })

  it('never sends bypass on initial launch, reconnect resume, or Restart even with full-access', async () => {
    let nextPaneId = 20
    let reattachDead = false
    let failResume = false
    mockState.coreCall.mockImplementation(async (method: string, params: Record<string, unknown>) => {
      if (method === 'agent.start') {
        if (failResume && params.resume === 'last') throw new Error('resume_unsupported: unavailable')
        nextPaneId += 1
        return { pane_id: nextPaneId, resumed: params.resume === 'last' }
      }
      if (method === 'pane.attach' && reattachDead) throw new Error(`no such pane: ${String(params.id)}`)
      return { scrollback: '' }
    })

    const api = createTauriPtyApi()
    const runtime = createTauriRuntimeApi()
    await api.spawn!(
      Object.assign(
        {
          cols: 90,
          rows: 25,
          cwd: 'D:/work/repo',
          tabId: 'tab-b',
          leafId: 'leaf-b',
          launchAgent: 'claude' as const,
          agentLaunch: fullAccessLaunch({ model: 'opus', effort: 'high' })
        },
        { bypass: true }
      )
    )
    expect(findAgentStartParams()).not.toHaveProperty('bypass')

    reattachDead = true
    mockState.coreCall.mockClear()
    await triggerReconnectAndFlush()
    expect(findAgentStartParams()).toEqual({ agent: 'claude', cwd: 'D:/work/repo', model: 'opus', effort: 'high', resume: 'last', cols: 90, rows: 25 })
    expect(findAgentStartParams()).not.toHaveProperty('bypass')

    failResume = true
    await triggerReconnectAndFlush()
    expect(buildRestartAgentLaunch({ rendererId: '21', coreId: '22', kind: 'agent', cols: 90, rows: 25, launchAgent: 'claude' }, 'wt-1')).toEqual({})

    reattachDead = false
    mockState.coreCall.mockClear()
    await runtime.call({ method: 'layout.apply', params: { command: { type: 'restartPane', tabId: 'tab-b', paneKey: 'tab-b:leaf-b' } } })
    await api.attachPane!({ worktreeId: 'wt-1::D:/work/repo', tabId: 'tab-b', leafId: 'leaf-b', cols: 90, rows: 25 })
    expect(findAgentStartParams()).toEqual({ agent: 'claude', cwd: 'D:/work/repo', model: 'opus', effort: 'high', cols: 90, rows: 25 })
    expect(findAgentStartParams()).not.toHaveProperty('bypass')
  })

  it('emits core-restart exit when resume_unsupported and restarts same agent without resume', async () => {
    let nextPaneId = 30
    let failResume = false
    let reattachDead = false
    mockState.coreCall.mockImplementation(async (method: string, params: Record<string, unknown>) => {
      if (method === 'agent.start') {
        if (failResume && params.resume === 'last') {
          throw new Error("resume_unsupported: agent 'opencode' does not support resume")
        }
        nextPaneId += 1
        return { pane_id: nextPaneId, resumed: false }
      }
      if (method === 'pane.attach' && reattachDead && params.id === 31) {
        throw new Error('no such pane: 31')
      }
      return { scrollback: '' }
    })

    const api = createTauriPtyApi()
    const runtime = createTauriRuntimeApi()
    const exits: Array<{ id: string; code: number; reason?: string }> = []
    api.onExit!((ev) => exits.push({ id: ev.id, code: ev.code, reason: ev.reason }))

    await api.spawn!({
      cols: 80,
      rows: 24,
      cwd: 'D:/work/oc',
      tabId: 'tab-oc',
      leafId: 'leaf-oc',
      launchAgent: 'opencode',
      agentLaunch: {
        launch: {
          agent: 'opencode',
          target: { kind: 'existing', worktree: 'wt-1' },
          sessionOptions: { effort: 'high' }
        }
      }
    })

    reattachDead = true
    failResume = true
    await triggerReconnectAndFlush()

    expect(exits).toEqual([{ id: '31', code: 1, reason: 'core-restart' }])

    const restartStartup = resolveTerminalProcessExitRestartStartup({
      paneId: 1,
      exitCode: 1,
      reason: 'core-restart',
      startup: {
        launchAgent: 'opencode',
        resumeOrigin: 'saved',
        resumeProviderSession: { key: 'session_id', id: 'old' }
      }
    })
    expect(restartStartup).toEqual({ launchAgent: 'opencode' })

    mockState.coreCall.mockClear()
    await runtime.call({
      method: 'layout.apply',
      params: { command: { type: 'restartPane', tabId: 'tab-oc', paneKey: 'tab-oc:leaf-oc' } }
    })
    const attached = await api.attachPane!({ worktreeId: 'wt-1::D:/work/oc', tabId: 'tab-oc', leafId: 'leaf-oc', cols: 80, rows: 24 })
    expect(attached.state).toBe('attached')
    if (attached.state !== 'attached') throw new Error('expected attached')
    expect(attached.terminal.id).toBe('32')
    const startCall = mockState.coreCall.mock.calls.find((c) => c[0] === 'agent.start')?.[1] as Record<string, unknown>
    expect(startCall).toEqual({ agent: 'opencode', cwd: 'D:/work/oc', effort: 'high', cols: 80, rows: 24 })
    expect(startCall).not.toHaveProperty('resume')
  })

  it('respawns shell pane at same cwd and writes info line on reconnect failure', async () => {
    let nextPaneId = 40
    let reattachDead = false
    mockState.coreCall.mockImplementation(async (method: string, params: Record<string, unknown>) => {
      if (method === 'pane.spawn') {
        nextPaneId += 1
        return { id: nextPaneId }
      }
      if (method === 'pane.attach' && reattachDead && params.id === 41) {
        throw new Error('no such pane: 41')
      }
      return { scrollback: '' }
    })

    const api = createTauriPtyApi()
    const dataEvents: Array<{ id: string; data: string }> = []
    api.onData!((ev) => dataEvents.push({ id: ev.id, data: ev.data }))

    const spawned = await api.spawn!({ cols: 110, rows: 32, cwd: 'D:/work/shell', tabId: 'tab-sh', leafId: 'leaf-sh' })
    expect(spawned.id).toBe('41')

    reattachDead = true
    mockState.coreCall.mockClear()
    await triggerReconnectAndFlush()

    expect(mockState.coreCall).toHaveBeenCalledWith('pane.spawn', { command: 'powershell.exe', args: [], cwd: 'D:/work/shell', cols: 110, rows: 32 })
    expect(mockState.coreCall).toHaveBeenCalledWith('pane.attach', { id: 42 })
    expect(dataEvents).toContainEqual({ id: '41', data: INFO_SHELL_RESTARTED })

    api.write!('41', 'dir\r', 'driving')
    expect(mockState.coreCall).toHaveBeenCalledWith('pane.write', { id: 42, data: 'dir\r' })
  })

  it('uses resume:last without bypass on cold start even when permissionMode is full-access', async () => {
    mockState.coreCall.mockImplementation(async (method: string) => {
      if (method === 'pane.list') return []
      if (method === 'agent.start') return { pane_id: 55, resumed: true }
      if (method === 'pane.attach') return { scrollback: '' }
      return { ok: true }
    })

    const api = createTauriPtyApi()
    const dataEvents: Array<{ id: string; data: string }> = []
    api.onData!((ev) => dataEvents.push({ id: ev.id, data: ev.data }))

    const res = await api.spawn!(
      Object.assign(
        {
          sessionId: '999',
          cols: 100,
          rows: 30,
          cwd: 'D:/work/cold',
          tabId: 'tab-cold',
          leafId: 'leaf-cold',
          launchAgent: 'claude' as const,
          agentLaunch: fullAccessLaunch({})
        },
        { bypass: true }
      )
    )
    expect(res).toEqual({ id: '55', launchAgent: 'claude' })
    expect(findAgentStartParams()).toEqual({ agent: 'claude', cwd: 'D:/work/cold', resume: 'last', cols: 100, rows: 30 })
    expect(findAgentStartParams()).not.toHaveProperty('bypass')
    expect(dataEvents).toContainEqual({ id: '55', data: INFO_AGENT_RESUMED })
  })

  it('emits core-restart exit without fresh spawn when cold start resume fails', async () => {
    mockState.coreCall.mockImplementation(async (method: string) => {
      if (method === 'pane.list') return []
      if (method === 'agent.start') {
        throw new Error("resume_unsupported: agent 'opencode' does not support resume")
      }
      return { ok: true }
    })

    const api = createTauriPtyApi()
    const exits: Array<{ id: string; code: number; reason?: string }> = []
    api.onExit!((ev) => exits.push({ id: ev.id, code: ev.code, reason: ev.reason }))

    const res = await api.spawn!({ sessionId: '777', cols: 80, rows: 24, cwd: 'D:/work/cold-fail', tabId: 'tab-cf', leafId: 'leaf-cf', launchAgent: 'opencode' })

    expect(res).toEqual({ id: '777', launchAgent: 'opencode' })
    expect(mockState.coreCall).toHaveBeenCalledTimes(2)
    expect(exits).toEqual([{ id: '777', code: 1, reason: 'core-restart' }])
  })

  it('does not spawn a new pane when reattach succeeds on reconnect', async () => {
    mockState.coreCall.mockImplementation(async (method: string) => {
      if (method === 'agent.start') return { pane_id: 61, resumed: false }
      if (method === 'pane.attach') return { scrollback: '' }
      return { ok: true }
    })

    const api = createTauriPtyApi()
    await api.spawn!({ cols: 80, rows: 24, cwd: 'D:/work/live', tabId: 'tab-live', leafId: 'leaf-live', launchAgent: 'claude' })
    mockState.coreCall.mockClear()

    await triggerReconnectAndFlush()

    expect(mockState.coreCall).toHaveBeenCalledTimes(1)
    expect(mockState.coreCall).toHaveBeenCalledWith('pane.attach', { id: 61 })
    expect(mockState.coreCall).not.toHaveBeenCalledWith('agent.start', expect.anything())
    expect(mockState.coreCall).not.toHaveBeenCalledWith('pane.spawn', expect.anything())
  })
})
