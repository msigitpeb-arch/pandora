import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mockState = vi.hoisted(() => {
  const runtimeCall = vi.fn()
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      api: {
        runtime: {
          call: (...args: unknown[]) => runtimeCall(...args)
        }
      }
    }
  })
  const coreCall = vi.fn()
  return { runtimeCall, coreCall, onCoreEvent: vi.fn() }
})

vi.mock('../core/core-client', () => ({
  isTauriRuntime: () => true,
  coreCall: (...args: unknown[]) => mockState.coreCall(...args),
  onCoreEvent: () => mockState.onCoreEvent()
}))

import { sendLayoutApply } from '@/runtime/workspace-layout/commands/layout-apply-send'
import { endsPreviewHere } from '@/store/slices/tabs/preview-tab-promotion'
import { createTauriRuntimeApi } from './runtime-api'
import { consumePendingWindowTabStart, registerPendingWindowTabStart } from './pty-window-tab-registry'

const ORIGINAL_PANDORA_TAURI = Reflect.get(globalThis, '__PANDORA_TAURI__')

function setPandoraTauriFlag(value: unknown): void {
  if (value === undefined) {
    Reflect.deleteProperty(globalThis, '__PANDORA_TAURI__')
    return
  }
  Reflect.set(globalThis, '__PANDORA_TAURI__', value)
}

describe('tauri local layout ownership & runtime layout.apply', () => {
  beforeEach(() => {
    mockState.runtimeCall.mockReset()
    mockState.coreCall.mockReset()
    setPandoraTauriFlag(true)
  })

  afterEach(() => {
    setPandoraTauriFlag(ORIGINAL_PANDORA_TAURI)
  })

  it('sendLayoutApply returns false locally for editor, diff, preview promotion, and tab moves without IPC', () => {
    const handlers = { apply: vi.fn(), asToday: vi.fn(), refused: vi.fn() }
    const editorSent = sendLayoutApply(
      {},
      '1::D:/mock-repo',
      {
        type: 'openEditorTab',
        tabId: 'tab-1',
        fileId: 'file-1',
        contentType: 'editor'
      },
      handlers
    )
    const diffSent = sendLayoutApply(
      {},
      '1::D:/mock-repo',
      {
        type: 'openEditorTab',
        tabId: 'tab-2',
        fileId: 'diff-1',
        contentType: 'diff'
      },
      handlers
    )
    const closeSent = sendLayoutApply(
      {},
      '1::D:/mock-repo',
      { type: 'closeTabs', tabIds: ['tab-1'] },
      handlers
    )
    const promoSent = sendLayoutApply(
      {},
      '1::D:/mock-repo',
      { type: 'promotePreviewTab', tabId: 'tab-1' },
      handlers
    )

    expect(editorSent).toBe(false)
    expect(diffSent).toBe(false)
    expect(closeSent).toBe(false)
    expect(promoSent).toBe(false)
    expect(mockState.runtimeCall).not.toHaveBeenCalled()
    expect(endsPreviewHere({}, '1::D:/mock-repo')).toBe(true)
  })

  it('sendLayoutApply preserves handlers.call for terminal.create and restartPane RPC', () => {
    const terminalCall = vi.fn().mockResolvedValue({ ok: true, result: { handle: 't1:l1' } })
    const handlers = { apply: vi.fn(), asToday: vi.fn(), call: terminalCall }
    const terminalSent = sendLayoutApply(
      {},
      '1::D:/mock-repo',
      { type: 'createTerminalTab', tabId: 't1', leafId: 'l1' },
      handlers
    )
    expect(terminalSent).toBe(true)
    expect(terminalCall).toHaveBeenCalledTimes(1)

    mockState.runtimeCall.mockResolvedValue({ ok: true, result: { ok: true, result: {} } })
    const restartSent = sendLayoutApply(
      {},
      '1::D:/mock-repo',
      { type: 'restartPane', tabId: 't1', paneKey: 't1:l1' },
      { apply: vi.fn(), asToday: vi.fn() }
    )
    expect(restartSent).toBe(true)
    expect(mockState.runtimeCall).toHaveBeenCalledTimes(1)
  })

  it('runtime-api handles terminal.create / restartPane and rejects unhandled layout.apply commands', async () => {
    const api = createTauriRuntimeApi()

    const editorRes = await api.call({
      method: 'layout.apply',
      params: { command: { type: 'openEditorTab', tabId: 't1' } }
    })
    expect(editorRes.ok).toBe(false)
    if (!editorRes.ok) {
      expect(editorRes.error.code).toBe('method_not_found')
    }

    const initialTermRes = await api.call({
      method: 'layout.apply',
      params: { command: { type: 'createTerminalTab', initial: 'activation' } }
    })
    expect(initialTermRes.ok).toBe(true)
    if (initialTermRes.ok) {
      expect(initialTermRes.result).toEqual({ ok: false, code: 'host_not_owned' })
    }

    const createRes = await api.call({
      method: 'terminal.create',
      params: { tabId: 't1', leafId: 'l1', worktree: 'id:1::D:/mock-repo', cwd: 'D:/mock-repo' }
    })
    expect(createRes.ok).toBe(true)

    const restartRes = await api.call({
      method: 'layout.apply',
      params: { command: { type: 'restartPane', tabId: 't1', paneKey: 't1:l1' } }
    })
    expect(restartRes.ok).toBe(true)
    expect(consumePendingWindowTabStart('t1:l1')).toBeUndefined()

    registerPendingWindowTabStart('t2:l1', { cwd: 'D:/mock-repo' })
    expect(consumePendingWindowTabStart('t2:l1')?.cwd).toBe('D:/mock-repo')
  })
})
