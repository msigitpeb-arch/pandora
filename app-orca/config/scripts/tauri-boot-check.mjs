import { resolve } from 'node:path'
import { chromium } from 'playwright-core'
import { build, preview } from 'vite'

const PREVIEW_PORT = 5175
const BOOT_TIMEOUT_MS = 20_000
const CONFIG_PATH = resolve('config/vite.tauri.config.ts')
const SCREENSHOT_CLEAN_PATH = resolve('out/tauri-boot.png')
const SCREENSHOT_RETURNING_PATH = resolve('out/tauri-boot-returning.png')
const SCREENSHOT_ONBOARDING_PATH = resolve('out/tauri-boot-onboarding.png')
const SCREENSHOT_SETTINGS_PATH = resolve('out/tauri-boot-settings.png')
const SHELL_SELECTOR = '[data-app-rail-item]'
const ONBOARDING_SELECTOR = '[data-onboarding-modal]'
const STATUS_BAR_SELECTOR = '[data-orca-status-bar]'
const ALERT_SELECTOR = '#root [role="alert"]'
const FORBIDDEN_ERROR_PATTERNS = [
  'render crash contained by boundary',
  'Failed to',
  'TypeError',
  'RuntimeRpcCallError'
]

async function launchBrowser() {
  for (const channel of ['msedge', 'chrome']) {
    try {
      return await chromium.launch({ channel, headless: true })
    } catch {
      continue
    }
  }
  throw new Error('Could not launch msedge or chrome via playwright-core.')
}

async function waitForBootOutcome(page, readySelector) {
  const deadline = Date.now() + BOOT_TIMEOUT_MS
  while (Date.now() < deadline) {
    const alertCount = await page.locator(ALERT_SELECTOR).count()
    if (alertCount > 0) {
      const alertText = await page.locator(ALERT_SELECTOR).first().innerText()
      return { status: 'alert', alertText }
    }
    const readyVisible = await page
      .locator(readySelector)
      .first()
      .isVisible()
      .catch(() => false)
    if (readyVisible) {
      return { status: 'ready', alertText: null }
    }
    await page.waitForTimeout(200)
  }
  return { status: 'timeout', alertText: null }
}

function hasForbiddenConsoleError(consoleErrors) {
  return consoleErrors.some((msg) =>
    FORBIDDEN_ERROR_PATTERNS.some((pattern) => msg.includes(pattern))
  )
}

function logPassResult(name, result, screenshotPath, checks, consoleErrors, pageErrors) {
  console.log(`tauri-boot-check[${name}] status=${result.status} screenshot=${screenshotPath}`)
  console.log(
    `checks[${name}] darkTheme=${checks.hasDarkTheme} statusBar=${checks.hasStatusBar} hasOrcaWord=${checks.hasOrcaWord} hasStarOnGithub=${checks.hasStarOnGithub} hasGitMissing=${checks.hasGitMissing} hasSessionRestoreFailed=${checks.hasSessionRestoreFailed} hasOpenDialog=${checks.hasOpenDialog}`
  )
  console.log(
    `errors[${name}] consoleErrors=${consoleErrors.length} pageErrors=${pageErrors.length}`
  )
  for (const err of consoleErrors) console.error(`[${name}][console.error] ${err}`)
  for (const err of pageErrors) console.error(`[${name}][pageerror] ${err}`)
  if (result.alertText) console.error(`[${name}][alert] ${result.alertText}`)
}

async function runPass(
  page,
  { name, screenshotPath, requireStatusBar, requireNoOpenDialog = false, readySelector = SHELL_SELECTOR }
) {
  const consoleErrors = []
  const pageErrors = []
  const onConsole = (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text())
  }
  const onPageError = (err) => {
    pageErrors.push(err.stack ?? err.message)
  }
  page.on('console', onConsole)
  page.on('pageerror', onPageError)

  try {
    const result = await waitForBootOutcome(page, readySelector)
    if (result.status === 'ready') {
      await page
        .locator(STATUS_BAR_SELECTOR)
        .first()
        .waitFor({ state: 'visible', timeout: 5_000 })
        .catch(() => {})
      await page.waitForTimeout(500)
    }
    await page.screenshot({ path: screenshotPath })
    const checks = await page.evaluate(() => {
      const bodyText = document.body.innerText || ''
      return {
        hasDarkTheme: document.documentElement.classList.contains('dark'),
        hasOrcaWord: /\borca\b/i.test(bodyText),
        hasStarOnGithub: bodyText.includes('Star on GitHub'),
        hasGitMissing: bodyText.includes('Git is not installed'),
        hasSessionRestoreFailed: bodyText.includes('Session restore failed'),
        hasOpenDialog: Boolean(document.querySelector('[role="dialog"]')),
        hasStatusBar: Boolean(document.querySelector('[data-orca-status-bar]'))
      }
    })
    logPassResult(name, result, screenshotPath, checks, consoleErrors, pageErrors)

    const checksFailed =
      !checks.hasDarkTheme ||
      checks.hasOrcaWord ||
      checks.hasStarOnGithub ||
      checks.hasGitMissing ||
      checks.hasSessionRestoreFailed ||
      (requireNoOpenDialog && checks.hasOpenDialog) ||
      (requireStatusBar && !checks.hasStatusBar)
    return (
      result.status === 'ready' &&
      !hasForbiddenConsoleError(consoleErrors) &&
      pageErrors.length === 0 &&
      !checksFailed
    )
  } finally {
    page.off('console', onConsole)
    page.off('pageerror', onPageError)
  }
}

async function runSettingsPass(page) {
  const consoleErrors = []
  const pageErrors = []
  const onConsole = (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text())
  }
  const onPageError = (err) => {
    pageErrors.push(err.stack ?? err.message)
  }
  page.on('console', onConsole)
  page.on('pageerror', onPageError)

  try {
    await page.keyboard.press('Control+,')
    const settingsShell = page.locator('.settings-view-shell').first()
    await settingsShell.waitFor({ state: 'visible', timeout: BOOT_TIMEOUT_MS })
    await page.waitForTimeout(300)

    const navButtons = settingsShell.locator('aside .space-y-5 button')
    const count = await navButtons.count()
    const visitedSections = []
    let sectionCrash = null

    for (let i = 0; i < count; i += 1) {
      const btn = navButtons.nth(i)
      const label = (await btn.innerText().catch(() => '')).trim()
      if (!label) {
        continue
      }
      if (!(await btn.isVisible().catch(() => false))) {
        continue
      }
      await btn.scrollIntoViewIfNeeded().catch(() => {})
      await btn.evaluate((el) => el.click())
      await page.waitForTimeout(150)
      visitedSections.push(label.replace(/\s+/g, ' '))
      const bodyText = await page.evaluate(() => document.body.innerText || '')
      if (
        bodyText.includes('This page hit an error') ||
        bodyText.includes('render crash contained by boundary')
      ) {
        sectionCrash = { section: label }
        break
      }
    }

    await page.screenshot({ path: SCREENSHOT_SETTINGS_PATH })
    await page.locator(SHELL_SELECTOR).first().click().catch(() => {})
    await page.waitForTimeout(200)
    console.log(
      `tauri-boot-check[settings] sections=${visitedSections.length} (${visitedSections.join(', ')}) screenshot=${SCREENSHOT_SETTINGS_PATH}`
    )
    console.log(`errors[settings] consoleErrors=${consoleErrors.length} pageErrors=${pageErrors.length}`)
    for (const err of consoleErrors) console.error(`[settings][console.error] ${err}`)
    for (const err of pageErrors) console.error(`[settings][pageerror] ${err}`)
    if (sectionCrash) {
      console.error(`[settings][crash] section="${sectionCrash.section}"`)
    }

    return (
      !sectionCrash &&
      visitedSections.length > 0 &&
      !hasForbiddenConsoleError(consoleErrors) &&
      pageErrors.length === 0
    )
  } finally {
    page.off('console', onConsole)
    page.off('pageerror', onPageError)
  }
}

async function main() {
  await build({ configFile: CONFIG_PATH, logLevel: 'warn' })
  const server = await preview({
    configFile: CONFIG_PATH,
    preview: { host: '127.0.0.1', port: PREVIEW_PORT, strictPort: true }
  })

  let browser = null

  try {
    browser = await launchBrowser()
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
    const url = `http://127.0.0.1:${PREVIEW_PORT}/index.html`

    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: BOOT_TIMEOUT_MS })
    const cleanOk = await runPass(page, {
      name: 'clean',
      screenshotPath: SCREENSHOT_CLEAN_PATH,
      requireStatusBar: false
    })

    await page.evaluate(() => {
      window.localStorage.setItem(
        'orca.web.onboarding.v1',
        JSON.stringify({
          flowVersion: 4,
          closedAt: Date.now(),
          outcome: 'completed',
          lastCompletedStep: 5
        })
      )
      window.localStorage.setItem('orca.web.ui.v1', JSON.stringify({ statusBarVisible: true }))
    })
    await page.reload({ waitUntil: 'domcontentloaded', timeout: BOOT_TIMEOUT_MS })
    const returningOk = await runPass(page, {
      name: 'returning',
      screenshotPath: SCREENSHOT_RETURNING_PATH,
      requireStatusBar: true,
      requireNoOpenDialog: true
    })

    const settingsOk = await runSettingsPass(page)

    await page.evaluate(() => {
      window.localStorage.removeItem('orca.web.onboarding.v1')
    })
    await page.reload({ waitUntil: 'domcontentloaded', timeout: BOOT_TIMEOUT_MS })
    const onboardingOk = await runPass(page, {
      name: 'onboarding',
      screenshotPath: SCREENSHOT_ONBOARDING_PATH,
      requireStatusBar: false,
      readySelector: ONBOARDING_SELECTOR
    })

    if (!cleanOk || !returningOk || !settingsOk || !onboardingOk) {
      process.exitCode = 1
    }
  } finally {
    await browser?.close()
    await new Promise((resolveClose) => server.httpServer.close(() => resolveClose()))
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
