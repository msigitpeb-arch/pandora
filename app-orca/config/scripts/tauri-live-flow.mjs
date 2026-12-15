import { mkdirSync } from 'node:fs'
import { basename, resolve } from 'node:path'
import { chromium } from 'playwright-core'
import { runLiveCreateWorktreeStep } from './tauri-boot/live-flow-create.mjs'
import { runLiveFilesAndChangesStep } from './tauri-boot/live-flow-files.mjs'
import { runLiveAgentLaunchStep, runLiveTerminalStep } from './tauri-boot/live-flow-terminal.mjs'

const CDP_URL = process.env.PANDORA_CDP_URL || 'http://127.0.0.1:9222'
const LIVE_REPO = process.env.PANDORA_LIVE_REPO || ''
const LIVE_AGENT = (process.env.PANDORA_LIVE_AGENT || '').trim()
const TIMEOUT_MS = 20_000
const CREATE_DIALOG_TIMEOUT_MS = 90_000
const ONBOARDING_TIMEOUT_MS = 60_000
const SIDEBAR_SELECTOR = '[data-contextual-tour-target="workspace-list"]'
const OUT_CONTEXT_MENU = resolve('out/live-context-menu.png')
const OUT_CREATE_DIALOG = resolve('out/live-create-dialog.png')
const OUT_SETTINGS = resolve('out/live-settings.png')
const OUT_DELETE_DIALOG = resolve('out/live-delete-dialog.png')

const RAIL_ITEM_SELECTOR = '[data-app-rail-item]'
const ONBOARDING_SELECTOR = '[data-onboarding-modal]'

async function getActivePage(browser) {
  for (const ctx of browser.contexts()) {
    const pages = ctx.pages()
    if (pages.length > 0) return pages[0]
  }
  const ctx = browser.contexts()[0] ?? (await browser.newContext())
  return ctx.waitForEvent('page', { timeout: TIMEOUT_MS })
}

async function clickIfEnabled(locator) {
  if (!(await locator.isVisible().catch(() => false))) return false
  if (await locator.isDisabled().catch(() => false)) return false
  await locator.click()
  return true
}

async function dismissOnboardingIfPresent(page) {
  const modal = page.locator(ONBOARDING_SELECTOR).first()
  if (!(await modal.isVisible().catch(() => false))) return

  const setUpLater = modal.locator('button:not([disabled]):has-text("Set up later")').first()
  if (await clickIfEnabled(setUpLater)) {
    const closed = await modal
      .waitFor({ state: 'hidden', timeout: 10_000 })
      .then(() => true)
      .catch(() => false)
    if (closed) return
  }

  await page.keyboard.press('Escape').catch(() => {})
  const skipBtn = page
    .locator('[role="dialog"]:not([data-onboarding-modal]) button:not([disabled])')
    .filter({ hasText: /^Skip$/i })
    .first()
  if (await skipBtn.waitFor({ state: 'visible', timeout: 5_000 }).then(() => true).catch(() => false)) {
    await clickIfEnabled(skipBtn)
  }
  await modal.waitFor({ state: 'hidden', timeout: ONBOARDING_TIMEOUT_MS })
}

async function openSettingsFromRail(page) {
  await page.locator(RAIL_ITEM_SELECTOR).last().click()
  const settingsItem = page.getByRole('menuitem', { name: 'Settings' }).first()
  await settingsItem.waitFor({ state: 'visible', timeout: TIMEOUT_MS })
  await settingsItem.click()
  await page.locator('.settings-view-shell').first().waitFor({ state: 'visible', timeout: TIMEOUT_MS })
}

async function dismissTourPopoverIfPresent(page) {
  const nameInput = page.locator('input[placeholder^="Type a name"]')
  const tour = page
    .locator('[role="dialog"]:not([data-onboarding-modal])')
    .filter({ hasText: /Pick a project/i, hasNot: nameInput })
    .last()
  if (!(await tour.isVisible().catch(() => false))) return
  const closeBtn = tour.locator('button[aria-label*="Close" i]:not([disabled])').first()
  if (await clickIfEnabled(closeBtn)) return
  const skipBtn = tour.locator('button:not([disabled])').filter({ hasText: /^Skip$/i }).first()
  if (await clickIfEnabled(skipBtn)) return
  const nextBtn = tour.locator('button:not([disabled])').filter({ hasText: /^Next$/i }).first()
  await clickIfEnabled(nextBtn)
}

async function dismissOpenDialogs(page) {
  await dismissOnboardingIfPresent(page)
  for (let i = 0; i < 8; i += 1) {
    const dialog = page.locator('[role="dialog"]:not([data-onboarding-modal])').last()
    if (!(await dialog.isVisible().catch(() => false))) return
    const closeBtn = dialog.locator('button[aria-label*="Close" i]:not([disabled])').first()
    if (await closeBtn.isVisible().catch(() => false)) {
      await closeBtn.click().catch(() => {})
    } else {
      await page.keyboard.press('Escape').catch(() => {})
    }
    await page.waitForTimeout(150)
  }
}

async function openWorktreeContextMenu(page, name) {
  const menu = page.locator('[role="menu"]').last()
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await dismissOpenDialogs(page)
    await page.getByText(name, { exact: false }).first().click({ button: 'right' })
    const appeared = await menu
      .waitFor({ state: 'visible', timeout: 3_000 })
      .then(() => true)
      .catch(() => false)
    if (appeared) return menu
    await page.keyboard.press('Escape').catch(() => {})
  }
  throw new Error(`Context menu did not appear for "${name}" after 3 attempts`)
}

async function runStep(results, name, fn) {
  try {
    const detail = await fn()
    results.push({ name, status: 'PASS', detail: detail ?? '' })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    results.push({ name, status: 'FAIL', detail: message })
  }
}

async function main() {
  if (!LIVE_REPO) {
    console.error('PANDORA_LIVE_REPO env var is required.')
    process.exit(1)
  }
  mkdirSync(resolve('out'), { recursive: true })

  const browser = await chromium.connectOverCDP(CDP_URL)
  const page = await getActivePage(browser)
  const consoleErrors = []
  const pageErrors = []
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text())
  })
  page.on('pageerror', (err) => {
    pageErrors.push(err.stack ?? err.message)
  })

  const results = []
  const repoName = basename(LIVE_REPO)

  await runStep(results, 'a.boot_and_onboarding', async () => {
    await Promise.race([
      page.locator(SIDEBAR_SELECTOR).first().waitFor({ state: 'visible', timeout: ONBOARDING_TIMEOUT_MS }),
      page.locator(ONBOARDING_SELECTOR).first().waitFor({ state: 'visible', timeout: ONBOARDING_TIMEOUT_MS })
    ])
    await dismissOnboardingIfPresent(page)
    await dismissOpenDialogs(page)
    await page.locator(ONBOARDING_SELECTOR).waitFor({ state: 'hidden', timeout: ONBOARDING_TIMEOUT_MS })
    await page.locator(SIDEBAR_SELECTOR).first().waitFor({ state: 'visible', timeout: ONBOARDING_TIMEOUT_MS })
  })

  await runStep(results, 'b.add_project', async () => {
    await dismissOpenDialogs(page)
    const res = await page.evaluate(
      async (repoPath) => window.api.repos.add({ path: repoPath }),
      LIVE_REPO
    )
    const alreadyRegistered =
      res && typeof res.error === 'string' && res.error.toLowerCase().includes('already registered')
    if ((!res || !('repo' in res)) && !alreadyRegistered) {
      throw new Error(`window.api.repos.add failed: ${JSON.stringify(res)}`)
    }
    await page.getByText(repoName, { exact: false }).first().waitFor({
      state: 'visible',
      timeout: TIMEOUT_MS
    })
    return alreadyRegistered
      ? 'Repo already registered; verified visible in sidebar'
      : 'Added via window.api.repos.add (native folder dialog cannot be clicked over CDP)'
  })

  await runStep(results, 'c.create_worktree', () =>
    runLiveCreateWorktreeStep(page, {
      repoPath: LIVE_REPO,
      repoName,
      timeoutMs: TIMEOUT_MS,
      createDialogTimeoutMs: CREATE_DIALOG_TIMEOUT_MS,
      screenshotPath: OUT_CREATE_DIALOG,
      dismissDialogs: dismissOpenDialogs,
      dismissTourPopover: dismissTourPopoverIfPresent
    })
  )

  await runStep(results, 'd.context_menu_pin_unread', async () => {
    await openWorktreeContextMenu(page, 'live-wt-1')
    await page.screenshot({ path: OUT_CONTEXT_MENU })
    await page.getByRole('menuitem', { name: /^Pin/ }).first().click()
    await page.getByText('Pinned', { exact: false }).first().waitFor({
      state: 'visible',
      timeout: TIMEOUT_MS
    })

    await openWorktreeContextMenu(page, 'live-wt-1')
    await page.getByRole('menuitem', { name: /Mark .*unread/i }).first().click()

    await openWorktreeContextMenu(page, 'live-wt-1')
    await page.getByRole('menuitem', { name: /^Mark\s+(?:as\s+)?read$/i }).first().waitFor({
      state: 'visible',
      timeout: TIMEOUT_MS
    })
    await page.keyboard.press('Escape').catch(() => {})
  })

  await runStep(results, 'e.settings_persistence', async () => {
    await dismissOpenDialogs(page)
    await openSettingsFromRail(page)
    const firstSwitch = page.locator('[role="switch"]:not([disabled])').first()
    await firstSwitch.waitFor({ state: 'visible', timeout: TIMEOUT_MS })
    const before = await firstSwitch.getAttribute('aria-checked')
    await firstSwitch.click()
    const expected = before === 'true' ? 'false' : 'true'
    await page.waitForTimeout(300)
    await page.screenshot({ path: OUT_SETTINGS })

    await page.reload({ waitUntil: 'domcontentloaded', timeout: TIMEOUT_MS })
    await page.locator(RAIL_ITEM_SELECTOR).first().waitFor({ state: 'visible', timeout: TIMEOUT_MS })
    await openSettingsFromRail(page)
    const reloadedSwitch = page.locator('[role="switch"]:not([disabled])').first()
    await reloadedSwitch.waitFor({ state: 'visible', timeout: TIMEOUT_MS })
    const after = await reloadedSwitch.getAttribute('aria-checked')
    if (after !== expected) {
      throw new Error(`Expected switch aria-checked=${expected} after reload, got ${after}`)
    }
    await page.locator(RAIL_ITEM_SELECTOR).first().click()
  })

  await runStep(results, 'g.terminal', () =>
    runLiveTerminalStep(page, {
      worktreeName: 'live-wt-1',
      timeoutMs: TIMEOUT_MS,
      dismissDialogs: dismissOpenDialogs
    })
  )

  if (LIVE_AGENT) {
    await runStep(results, 'h.agent_launch', () =>
      runLiveAgentLaunchStep(page, {
        agentId: LIVE_AGENT,
        worktreeName: 'live-wt-1',
        timeoutMs: TIMEOUT_MS,
        dismissDialogs: dismissOpenDialogs
      })
    )
  }

  await runStep(results, 'i.files_and_changes', () =>
    runLiveFilesAndChangesStep(page, {
      worktreeName: 'live-wt-1',
      timeoutMs: TIMEOUT_MS,
      dismissDialogs: dismissOpenDialogs
    })
  )

  await runStep(results, 'f.delete_worktree', async () => {
    await openWorktreeContextMenu(page, 'live-wt-1')
    await page.getByRole('menuitem', { name: 'Delete' }).first().click()
    const confirm = page
      .locator('[role="dialog"] button, [role="alertdialog"] button')
      .filter({ hasText: /^Delete$/i })
      .first()
    await confirm.waitFor({ state: 'visible', timeout: TIMEOUT_MS })
    await page.screenshot({ path: OUT_DELETE_DIALOG })
    await confirm.click()
    await page.getByText('live-wt-1', { exact: false }).first().waitFor({
      state: 'detached',
      timeout: TIMEOUT_MS
    })
  })

  console.log('\n--- tauri-live-flow summary ---')
  for (const r of results) {
    console.log(`${r.status} ${r.name}${r.detail ? ` (${r.detail})` : ''}`)
  }
  for (const err of consoleErrors) console.error(`[console.error] ${err}`)
  for (const err of pageErrors) console.error(`[pageerror] ${err}`)

  await browser.close()
  if (results.some((r) => r.status === 'FAIL')) {
    process.exit(1)
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
