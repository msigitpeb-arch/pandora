import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../core/core-client', () => ({
  isTauriRuntime: () => false,
  coreCall: vi.fn()
}))

import { getDefaultWorkspaceSession } from '../../../../shared/orca-profiles/constants'
import { AcknowledgedWorkspaceSessionEntries } from '../../lib/workspace/persistence/workspace-session-acknowledged-entries'
import { sendHostEntries } from '../../lib/workspace/persistence/workspace-session-host-entries-write'
import { createTauriAgentStatusApi } from './agent-status-api'
import { consumePendingWindowTabStart, resetWindowTabStartRegistry } from './pty-window-tab-registry'
import { createTauriRuntimeApi } from './runtime-api'
import { createSafeDefaultSettings, createTauriSettingsStateApi } from './settings-api'
import { buildWorktreeRecord } from './worktrees-mapping'

function installLocalStorageStub(): () => void {
  const store = new Map<string, string>()
  const prevWindow = globalThis.window
  const storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'clear'> = {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, val) => {
      store.set(key, val)
    },
    removeItem: (key) => {
      store.delete(key)
    },
    clear: () => {
      store.clear()
    }
  }
  Object.defineProperty(globalThis, 'window', {
    value: { localStorage: storage },
    configurable: true,
    writable: true
  })
  return () => {
    Object.defineProperty(globalThis, 'window', {
      value: prevWindow,
      configurable: true,
      writable: true
    })
  }
}

describe('tauri session, runtime, agentStatus, and worktree mapping', () => {
  let restoreWindow: (() => void) | null = null

  beforeEach(() => {
    resetWindowTabStartRegistry()
    restoreWindow = installLocalStorageStub()
  })

  afterEach(() => {
    restoreWindow?.()
    restoreWindow = null
  })

  it('session.set, patch, and patchEntries return status objects and drive sendHostEntries cleanly', async () => {
    const { session } = createTauriSettingsStateApi(createSafeDefaultSettings())
    const setResult = await session.set({
      ...getDefaultWorkspaceSession(),
      activeWorktreeId: 'wt-0'
    })
    expect(setResult).toEqual({ status: 'applied' })

    const patchResult = await session.patchEntries!({
      entries: {},
      fields: { activeWorktreeId: 'wt-1' }
    })
    expect(patchResult).toEqual({ status: 'applied' })

    const acknowledged = new AcknowledgedWorkspaceSessionEntries()
    const ackFn = vi.fn()
    await expect(
      sendHostEntries(
        session.patchEntries!,
        { patch: { entries: {}, fields: { activeWorktreeId: 'wt-2' } }, acknowledge: ackFn },
        'local',
        acknowledged
      )
    ).resolves.toBeUndefined()
    expect(ackFn).toHaveBeenCalledTimes(1)
    expect((await session.get()).activeWorktreeId).toBe('wt-2')
  })

  it('runtime.subscribe refuses layout.subscribe with method_not_found and reports hostPlatform', async () => {
    vi.stubGlobal('navigator', { platform: 'Win32', userAgent: 'Mozilla/5.0' })
    const runtime = createTauriRuntimeApi()
    const status = await runtime.getStatus()
    vi.unstubAllGlobals()
    expect(status.hostPlatform).toBe('win32')

    const responses: unknown[] = []
    await runtime.subscribe({ method: 'layout.subscribe', params: {} }, (res) => {
      responses.push(res)
    })
    await new Promise<void>((resolve) => queueMicrotask(resolve))
    expect(responses).toEqual([
      {
        id: 'tauri-layout-subscribe',
        ok: false,
        error: {
          code: 'method_not_found',
          message: 'Layout stream is unavailable in Tauri.'
        }
      }
    ])
  })

  it('runtime.call handles layout.apply for initial createTerminalTab, startPane, and restartPane', async () => {
    const runtime = createTauriRuntimeApi()

    const initialCreate = await runtime.call({
      method: 'layout.apply',
      params: {
        command: { type: 'createTerminalTab', initial: 'activation', worktreeId: 'wt-1' }
      }
    })
    expect(initialCreate).toEqual({
      id: 'tauri-layout-apply',
      ok: true,
      result: { ok: false, code: 'host_not_owned' },
      _meta: { runtimeId: 'tauri-local' }
    })

    const startPane = await runtime.call({
      method: 'layout.apply',
      params: { command: { type: 'startPane', tabId: 't1', leafId: 'l1' } }
    })
    expect(startPane).toEqual({
      id: 'tauri-layout-apply',
      ok: true,
      result: { ok: true, result: {} },
      _meta: { runtimeId: 'tauri-local' }
    })

    await runtime.call({
      method: 'terminal.create',
      params: { worktree: 'id:r1::D:\\repo', tabId: 't1', leafId: 'l1', shell: 'powershell.exe' }
    })
    const restart = await runtime.call({
      method: 'layout.apply',
      params: { command: { type: 'restartPane', tabId: 't1', paneKey: 't1:l1' } }
    })
    expect(restart.ok).toBe(true)
    expect(consumePendingWindowTabStart('t1:l1')).toBeUndefined()
  })

  it('provides safe agentStatus snapshots and preserves worktree metadata fields', async () => {
    const agentStatus = createTauriAgentStatusApi()
    expect(await agentStatus.getSnapshot()).toEqual([])
    expect(await agentStatus.getMigrationUnsupportedSnapshot()).toEqual([])

    const wt = buildWorktreeRecord({
      repoId: 'r1',
      path: 'D:\\repo\\wt',
      branch: 'feat/test',
      isMainWorktree: false,
      createdAt: 1000,
      meta: {
        lastTerminalUseAt: 2000,
        createdWithAgent: 'claude',
        smartTier: 'working',
        smartAt: 3000,
        priorWorktreeIds: ['r1::old']
      }
    })
    expect(wt.hostId).toBe('local')
    expect(wt.lastTerminalUseAt).toBe(2000)
    expect(wt.createdWithAgent).toBe('claude')
    expect(wt.smartTier).toBe('working')
    expect(wt.smartAt).toBe(3000)
    expect(wt.priorWorktreeIds).toEqual(['r1::old'])
  })
})
