// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'

const invoke = vi.hoisted(() => vi.fn(async (_cmd: string, _args?: unknown) => undefined))
vi.mock('@tauri-apps/api/core', () => ({ invoke }))
vi.mock('@tauri-apps/api/app', () => ({ getVersion: async () => '1.2.3' }))

import { installUncaughtErrorLog } from './renderer-log'

afterEach(() => vi.unstubAllGlobals())

it('logs an uncaught error once and ignores ResizeObserver noise', async () => {
  vi.stubGlobal('__TAURI_INTERNALS__', {})
  const uninstall = installUncaughtErrorLog()
  const fire = (message: string): boolean =>
    window.dispatchEvent(new ErrorEvent('error', { message, error: new Error(message) }))
  fire('boom')
  fire('boom')
  fire('ResizeObserver loop completed with undelivered notifications.')
  await vi.waitFor(() => expect(invoke).toHaveBeenCalled())
  uninstall()
  fire('after uninstall')
  await Promise.resolve()
  expect(invoke).toHaveBeenCalledOnce()
  expect(String((invoke.mock.calls[0]?.[1] as { entry: string }).entry)).toContain('boom')
})
