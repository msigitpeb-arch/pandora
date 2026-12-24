import { afterEach, expect, it, vi } from 'vitest'

const invoke = vi.hoisted(() => vi.fn(async (_cmd: string, _args?: unknown) => undefined))
vi.mock('@tauri-apps/api/core', () => ({ invoke }))
vi.mock('@tauri-apps/api/app', () => ({ getVersion: async () => '1.2.3' }))

import { createTauriDiagnosticsApi } from './diagnostics-api'

const error = {
  boundaryId: 'sidebar.worktrees',
  surface: 'sidebar',
  errorName: 'Error',
  errorMessage: 'boom'
} as const

afterEach(() => {
  vi.unstubAllGlobals()
  invoke.mockClear()
})

it('writes renderer errors to the local log with the app version', async () => {
  vi.stubGlobal('window', { __TAURI_INTERNALS__: {} })
  const result = await createTauriDiagnosticsApi().crashReports.recordRendererError(error)
  expect(result).toEqual({ ok: true, report: null, deduped: false })
  const [command, args] = invoke.mock.calls[0] ?? []
  expect(command).toBe('log_renderer_error')
  expect(JSON.parse((args as { entry: string }).entry)).toMatchObject({ ...error, version: '1.2.3' })
})

it('records nothing outside the Tauri runtime', async () => {
  const result = await createTauriDiagnosticsApi().crashReports.recordRendererError(error)
  expect(result.ok).toBe(false)
  expect(invoke).not.toHaveBeenCalled()
})
