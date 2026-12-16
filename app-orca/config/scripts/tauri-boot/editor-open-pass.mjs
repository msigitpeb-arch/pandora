import {
  attachErrorCollectors,
  BOOT_TIMEOUT_MS,
  hasForbiddenConsoleError,
  waitForBootOutcome
} from './boot-helpers.mjs'
import { logSafetyAudit } from './safety-audit.mjs'

function mockEditorTauriInitScript() {
  const callbacks = new Map()
  let nextCbId = 1
  const fileState = { content: 'hello from mock\n', mtimeMs: 1700000001000 }
  const kv = {
    'orca.onboarding': JSON.stringify({ flowVersion: 4, closedAt: Date.now(), outcome: 'completed', lastCompletedStep: 5 }),
    'orca.ui': JSON.stringify({ statusBarVisible: true, rightSidebarOpen: true }),
    'orca.workspaceSession': JSON.stringify({ activeRepoId: '1', activeWorktreeId: '1::D:/mock-repo', activeTabId: null, tabsByWorktree: {}, terminalLayoutsByTabId: {} })
  }
  window.localStorage.setItem('orca.web.onboarding.v1', kv['orca.onboarding'])
  window.localStorage.setItem('orca.web.ui.v1', kv['orca.ui'])
  window.__EDITOR_READ_CALLS__ = []
  window.__EDITOR_WRITE_CALLS__ = []
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} }

  const rpcHandlers = {
    'setting.get': (p) => ({ value: kv[p.key] ?? null }),
    'setting.set': (p) => ((kv[p.key] = JSON.stringify(p.value)), true),
    'project.list': () => [{ id: 1, path: 'D:/mock-repo', name: 'mock-repo', created_at: 1000, branch: 'main' }],
    'project.discovered_worktrees': () => ({ groups: [{ root: 'D:/mock-repo', worktrees: [{ path: 'D:/mock-repo', branch: 'main' }] }] }),
    'orch.list': () => [],
    'git.branches': () => ({ branches: ['main'], current: 'main' }),
    'git.status': () => ({ branch: 'main', head: 'abc1234', upstream: null, ahead: 0, behind: 0, entries: [{ path: 'hello.txt', index: '?', worktree: '?', conflicted: false }] }),
    'git.check_ignored': () => [],
    'git.upstream_status': () => ({ upstream: null, ahead: 0, behind: 0 }),
    'git.branch_compare': () => ({ baseRef: 'main', mergeBase: 'abc1234', ahead: 0, behind: 0, files: [] }),
    'git.history': () => [],
    'git.diff': () => ({ originalContent: '', modifiedContent: '', isBinary: false }),
    'pane.list': () => [],
    'pane.attach': () => ({ scrollback: '' }),
    'fs.read_dir': () => [{ name: 'hello.txt', isDirectory: false, isSymlink: false }],
    'fs.read_file': (p) => {
      window.__EDITOR_READ_CALLS__.push({ filePath: p.filePath })
      return { content: fileState.content, isBinary: false, tooLarge: false, size: fileState.content.length, mtimeMs: fileState.mtimeMs }
    },
    'fs.write_file': (p) => {
      window.__EDITOR_WRITE_CALLS__.push({ filePath: p.filePath, content: p.content, expectedMtimeMs: p.expectedMtimeMs })
      fileState.content = String(p.content ?? '')
      fileState.mtimeMs += 1000
      return { mtimeMs: fileState.mtimeMs, size: fileState.content.length }
    },
    'fs.stat': () => ({ size: fileState.content.length, isDirectory: false, isFile: true, isSymlink: false, mtimeMs: fileState.mtimeMs }),
    'fs.exists': (p) => (Array.isArray(p.paths) ? p.paths.map(() => true) : []),
    'fs.watch': () => true,
    'fs.unwatch': () => true
  }
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main', windowLabel: 'main' } },
    transformCallback: (cb) => { const id = nextCbId++; callbacks.set(id, cb); return id },
    unregisterCallback: (id) => { callbacks.delete(id) },
    async invoke(cmd, args = {}) {
      if (cmd === 'core_connect') return true
      if (cmd.startsWith('plugin:event|')) return 0
      if (cmd === 'plugin:window|is_maximized') return false
      if (cmd.startsWith('plugin:window|') || cmd !== 'core_call') return null
      return rpcHandlers[args.method]?.(args.params ?? {}) ?? { ok: true }
    }
  }
}

async function installRuntimeSpy(page) {
  await page.waitForFunction(() => Boolean(window.api?.runtime?.call), null, { timeout: BOOT_TIMEOUT_MS })
  await page.evaluate(() => {
    const origCall = window.api.runtime.call
    window.__RUNTIME_CALLS__ = []
    window.api.runtime.call = (args) => (window.__RUNTIME_CALLS__.push(args), origCall(args))
  })
}

async function openExplorerAndClickFile(page) {
  const sidebarOpen = await page.locator('[data-right-sidebar-open]').count()
  if (sidebarOpen === 0) {
    const toggle = page.locator('button[aria-label*="Toggle right sidebar" i], button[aria-label*="Show panel" i]').first()
    await toggle.waitFor({ state: 'visible', timeout: BOOT_TIMEOUT_MS })
    await toggle.click()
  }
  const explorerTab = page.locator('[data-activity-item-id="explorer"]').first()
  await explorerTab.waitFor({ state: 'visible', timeout: BOOT_TIMEOUT_MS })
  await explorerTab.click()
  const row = page.locator('[data-file-explorer-row]').filter({ hasText: 'hello.txt' }).first()
  await row.waitFor({ state: 'visible', timeout: BOOT_TIMEOUT_MS })
  await row.click()
}

async function verifyMonacoAndSave(page) {
  const viewLines = page.locator('.monaco-editor .view-lines').first()
  await viewLines.waitFor({ state: 'visible', timeout: BOOT_TIMEOUT_MS }).catch(() => {})
  await page
    .waitForFunction(
      () => (document.querySelector('.monaco-editor .view-lines')?.textContent ?? '').replace(/\u00a0/g, ' ').includes('hello from mock'),
      null,
      { timeout: BOOT_TIMEOUT_MS }
    )
    .catch(() => {})
  if (await viewLines.isVisible().catch(() => false)) {
    await viewLines.click()
    await page.keyboard.type('!')
    await page.keyboard.press('ControlOrMeta+s')
    await page
      .waitForFunction(() => Array.isArray(window.__EDITOR_WRITE_CALLS__) && window.__EDITOR_WRITE_CALLS__.length > 0, null, { timeout: 5_000 })
      .catch(() => {})
  }
  return page.evaluate(() => ({
    editorText: (document.querySelector('.monaco-editor .view-lines')?.textContent ?? '').replace(/\u00a0/g, ' '),
    readCalls: window.__EDITOR_READ_CALLS__,
    writeCalls: window.__EDITOR_WRITE_CALLS__,
    runtimeCalls: window.__RUNTIME_CALLS__
  }))
}

function logEditorFailure(collectors, detail) {
  if (detail) console.error(detail)
  for (const msg of collectors.consoleErrors) console.error(`[editor-open] ${msg}`)
  for (const err of collectors.pageErrors) console.error(`[editor-open][pageerror] ${err}`)
}

export async function runEditorOpenPass(browser, url) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const page = await context.newPage()
  const collectors = attachErrorCollectors(page, { includeWarnings: true })
  try {
    await page.addInitScript(mockEditorTauriInitScript)
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: BOOT_TIMEOUT_MS })
    const result = await waitForBootOutcome(page, '[data-contextual-tour-target="tab-create-menu"]')
    if (result.status !== 'ready') {
      logEditorFailure(collectors, `tauri-boot-check[editor-open] boot failed: status=${result.status} alert=${result.alertText}`)
      return false
    }
    await installRuntimeSpy(page)
    await openExplorerAndClickFile(page)
    const info = await verifyMonacoAndSave(page)
    const openEditorCalls = info.runtimeCalls.filter((c) => c?.method === 'layout.apply' && c?.params?.command?.type === 'openEditorTab')
    console.log(
      `tauri-boot-check[editor-open] readCalls=${info.readCalls.length} writeCalls=${info.writeCalls.length} expectedMtimeMs=${info.writeCalls[0]?.expectedMtimeMs ?? 'none'} layoutOpenCalls=${openEditorCalls.length} hasMockText=${info.editorText.includes('hello from mock')}`
    )
    const safetyOk = logSafetyAudit('editor-open', collectors)
    const ok =
      info.readCalls.length > 0 &&
      info.writeCalls.length > 0 &&
      typeof info.writeCalls[0]?.expectedMtimeMs === 'number' &&
      openEditorCalls.length === 0 &&
      info.editorText.includes('hello from mock') &&
      !hasForbiddenConsoleError(collectors.consoleErrors) &&
      collectors.pageErrors.length === 0 &&
      safetyOk
    if (!ok) logEditorFailure(collectors)
    return ok
  } finally {
    collectors.detach()
    await context.close()
  }
}
