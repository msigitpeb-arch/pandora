import {
  attachErrorCollectors,
  BOOT_TIMEOUT_MS,
  hasForbiddenConsoleError,
  waitForBootOutcome
} from './boot-helpers.mjs'
import { logSafetyAudit } from './safety-audit.mjs'

function mockTauriInitScript() {
  const callbacks = new Map(), panes = []
  let nextCbId = 1
  const kv = {
    'orca.onboarding': JSON.stringify({ flowVersion: 4, closedAt: Date.now(), outcome: 'completed', lastCompletedStep: 5 }),
    'orca.ui': JSON.stringify({ statusBarVisible: true }),
    'orca.workspaceSession': JSON.stringify({ activeRepoId: '1', activeWorktreeId: '1::D:/mock-repo', activeTabId: null, tabsByWorktree: {}, terminalLayoutsByTabId: {} })
  }
  window.localStorage.setItem('orca.web.onboarding.v1', kv['orca.onboarding'])
  window.localStorage.setItem('orca.web.ui.v1', kv['orca.ui'])
  window.__TAURI_SPAWN_CALLS__ = []
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} }

  const rpcHandlers = {
    'setting.get': (p) => ({ value: kv[p.key] ?? null }),
    'setting.set': (p) => ((kv[p.key] = JSON.stringify(p.value)), true),
    'project.list': () => [{ id: 1, path: 'D:/mock-repo', name: 'mock-repo', created_at: 1000, branch: 'main' }],
    'project.discovered_worktrees': () => ({ groups: [{ root: 'D:/mock-repo', worktrees: [{ path: 'D:/mock-repo', branch: 'main' }] }] }),
    'orch.list': () => [],
    'git.branches': () => ({ branches: ['main'], current: 'main' }),
    'pane.list': () => panes,
    'pane.attach': () => ({ scrollback: '' }),
    'pane.spawn': (p) => {
      const id = 101 + panes.length
      panes.push({ id, command: p.command, args: p.args ?? [], cwd: p.cwd ?? null, cols: p.cols ?? 80, rows: p.rows ?? 24, status: 'running' })
      window.__TAURI_SPAWN_CALLS__.push(p)
      return { id }
    }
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

async function installPtySpies(page) {
  await page.waitForFunction(() => Boolean(window.api?.pty?.spawn), null, {
    timeout: BOOT_TIMEOUT_MS
  })
  await page.evaluate(() => {
    const origSpawn = window.api.pty.spawn
    window.__PTY_SPAWN_SPY__ = []
    window.api.pty.spawn = (opts) => (window.__PTY_SPAWN_SPY__.push(opts), origSpawn(opts))
    const origAttachPane = window.api.pty.attachPane
    window.__PTY_ATTACH_SPY__ = []
    window.api.pty.attachPane = (opts) => (window.__PTY_ATTACH_SPY__.push(opts), origAttachPane(opts))
    const origRuntimeCall = window.api.runtime.call
    window.__RUNTIME_CALLS__ = []
    window.api.runtime.call = (args) => (window.__RUNTIME_CALLS__.push(args), origRuntimeCall(args))
  })
}

// Why: the PowerShell entry only exists when the host is Windows; other hosts get a plain entry.
async function triggerTerminalSpawn(page) {
  await page.locator('[data-contextual-tour-target="tab-create-menu"]').first().click()
  const psItem = page.locator('button[aria-label="New Terminal: PowerShell"]').first()
  const plainItem = page.locator('button[aria-label="New Terminal"]').first()
  await psItem.or(plainItem).first().waitFor({ state: 'visible', timeout: 5_000 })
  const usedPowerShell = await psItem.isVisible()
  await (usedPowerShell ? psItem : plainItem).click()
  await page
    .waitForFunction(
      () =>
        Array.isArray(window.__PTY_SPAWN_SPY__) &&
        window.__PTY_SPAWN_SPY__.length > 0 &&
        document.querySelectorAll('[data-tab-strip-slot], [role="tab"]').length > 0 &&
        document.querySelectorAll('.xterm-helper-textarea').length > 0,
      null,
      { timeout: BOOT_TIMEOUT_MS }
    )
    .catch(() => {})
  const info = await page.evaluate(() => ({
    spyCalls: window.__PTY_SPAWN_SPY__,
    attachCalls: window.__PTY_ATTACH_SPY__,
    runtimeCalls: window.__RUNTIME_CALLS__,
    coreSpawnCalls: window.__TAURI_SPAWN_CALLS__,
    tabCount: document.querySelectorAll('[data-tab-strip-slot], [role="tab"]').length,
    xtermCount: document.querySelectorAll('.xterm-helper-textarea').length
  }))
  return { ...info, usedPowerShell }
}

function logSpawnFailure(collectors, prefix, detail) {
  if (detail) console.error(detail)
  for (const msg of collectors.consoleErrors) console.error(`[${prefix}] ${msg}`)
  for (const err of collectors.pageErrors) console.error(`[${prefix}][pageerror] ${err}`)
}

export async function runTerminalSpawnPass(browser, url) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const page = await context.newPage()
  const collectors = attachErrorCollectors(page, { includeWarnings: true })
  try {
    await page.addInitScript(mockTauriInitScript)
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: BOOT_TIMEOUT_MS })
    const result = await waitForBootOutcome(page, '[data-contextual-tour-target="tab-create-menu"]')
    if (result.status !== 'ready') {
      logSpawnFailure(collectors, 'terminal-spawn', `tauri-boot-check[terminal-spawn] boot failed: status=${result.status} alert=${result.alertText}`)
      return false
    }
    await installPtySpies(page)
    const info = await triggerTerminalSpawn(page)
    console.log(
      `tauri-boot-check[terminal-spawn] tabs=${info.tabCount} xterm=${info.xtermCount} spyCalls=${info.spyCalls.length} attachCalls=${info.attachCalls.length} runtimeCalls=${JSON.stringify(info.runtimeCalls.map((c) => c.method))} shell=${info.spyCalls[0]?.shellOverride ?? 'none'} cwd=${info.coreSpawnCalls[0]?.cwd ?? 'none'}`
    )
    if (info.tabCount === 0 || info.spyCalls.length === 0 || info.xtermCount === 0) {
      logSpawnFailure(collectors, 'terminal-spawn')
    }
    const safetyOk = logSafetyAudit('terminal-spawn', collectors)
    return (
      info.tabCount > 0 &&
      info.xtermCount > 0 &&
      info.spyCalls.length > 0 &&
      (!info.usedPowerShell || info.spyCalls[0]?.shellOverride === 'powershell.exe') &&
      info.coreSpawnCalls.length > 0 &&
      !hasForbiddenConsoleError(collectors.consoleErrors) &&
      collectors.pageErrors.length === 0 &&
      safetyOk
    )
  } finally {
    collectors.detach()
    await context.close()
  }
}
