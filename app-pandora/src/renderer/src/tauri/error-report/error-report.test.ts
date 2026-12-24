// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const invoke = vi.hoisted(() => vi.fn(async (_cmd: string, _args?: unknown) => undefined))
vi.mock('@tauri-apps/api/core', () => ({ invoke }))
vi.mock('@tauri-apps/api/app', () => ({ getVersion: async () => '1.2.3' }))

import {
  copyErrorReport,
  formatErrorReport,
  openErrorIssue,
  primeErrorReportVersion
} from './error-report'

const writeText = vi.fn(async (_text: string) => undefined)

beforeEach(async () => {
  vi.stubGlobal('__TAURI_INTERNALS__', {})
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
  await primeErrorReportVersion()
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

it('hides personal paths and secrets but keeps the stack location', () => {
  const error = new Error('ENOENT /home/budi/proyek/rahasia.txt token=abc123def456')
  error.stack = [
    `Error: ${error.message}`,
    'at a (C:\\Users\\Budi\\app\\x.js:1:2)',
    'at b (C:/Users/Budi/app/y.js:1:2)',
    'at c (http://tauri.localhost/assets/App-abc.js:12:34)',
    'at d (tauri://localhost/assets/App-abc.js:56:78)'
  ].join('\n')
  const report = formatErrorReport({ source: 'sidebar.worktrees', error })
  expect(report).not.toMatch(/budi|rahasia|abc123def456/i)
  expect(report).toContain('Pandora 1.2.3')
  expect(report).toContain('Source: sidebar.worktrees')
  expect(report).toContain('App-abc.js:12:34')
  expect(report).toContain('App-abc.js:56:78')
})

it('includes the message of WebKit stacks and the error cause', () => {
  const error = new Error('chunk failed', { cause: new Error('network down') })
  error.stack = 'render@tauri://localhost/assets/App.js:1:2'
  const report = formatErrorReport({ source: 'boot', error })
  expect(report).toContain('Error: chunk failed')
  expect(report).toContain('Caused by: Error: network down')
})

it('rejects when neither clipboard path works', async () => {
  writeText.mockRejectedValueOnce(new Error('denied'))
  document.execCommand = vi.fn(() => false)
  await expect(copyErrorReport({ source: 'toast', error: 'x' })).rejects.toThrow('denied')
  expect(document.querySelector('textarea')).toBeNull()
})

it('copies the full report and opens the form with a redacted title', async () => {
  await openErrorIssue({ source: 'toast', error: 'Cannot read /home/budi/proyek/a.txt' })
  expect(writeText).toHaveBeenCalledOnce()
  expect(invoke).toHaveBeenCalledWith('open_issue_report', {
    title: expect.stringMatching(/^Cannot read (?!.*budi)/),
    version: '1.2.3',
    logs: writeText.mock.calls[0]?.[0]
  })
})
