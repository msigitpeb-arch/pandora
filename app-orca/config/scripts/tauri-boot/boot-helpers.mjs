import { chromium } from 'playwright-core'
import { attachSafetyCollectors, logSafetyAudit } from './safety-audit.mjs'

export const BOOT_TIMEOUT_MS = 20_000
export const SHELL_SELECTOR = '[data-app-rail-item]'
export const ONBOARDING_SELECTOR = '[data-onboarding-modal]'
const STATUS_BAR_SELECTOR = '[data-orca-status-bar]'
const ALERT_SELECTOR = '#root [role="alert"]'
const FORBIDDEN_ERROR_PATTERNS = [
  'render crash contained by boundary',
  'Failed to',
  'TypeError',
  'RuntimeRpcCallError'
]

export async function launchBrowser() {
  for (const channel of ['msedge', 'chrome']) {
    try {
      return await chromium.launch({ channel, headless: true })
    } catch {
      continue
    }
  }
  throw new Error('Could not launch msedge or chrome via playwright-core.')
}

export async function waitForBootOutcome(page, readySelector) {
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

export function hasForbiddenConsoleError(consoleErrors) {
  return consoleErrors.some((msg) =>
    FORBIDDEN_ERROR_PATTERNS.some((pattern) => msg.includes(pattern))
  )
}

export function attachErrorCollectors(page, { includeWarnings = false } = {}) {
  const consoleErrors = []
  const pageErrors = []
  const safety = attachSafetyCollectors(page)
  const onConsole = (msg) => {
    const type = msg.type()
    if (type === 'error' || (includeWarnings && type === 'warning')) {
      consoleErrors.push(includeWarnings ? `[${type}] ${msg.text()}` : msg.text())
    }
  }
  const onPageError = (err) => {
    pageErrors.push(err.stack ?? err.message)
  }
  page.on('console', onConsole)
  page.on('pageerror', onPageError)
  return {
    consoleErrors,
    pageErrors,
    get fallbackWarnings() {
      return safety.fallbackWarnings
    },
    get disallowedRequests() {
      return safety.disallowedRequests
    },
    detach() {
      page.off('console', onConsole)
      page.off('pageerror', onPageError)
      safety.detach()
    }
  }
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

async function evaluatePageChecks(page) {
  return page.evaluate(() => {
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
}

export async function runPass(
  page,
  { name, screenshotPath, requireStatusBar, requireNoOpenDialog = false, readySelector = SHELL_SELECTOR }
) {
  const collectors = attachErrorCollectors(page)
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
    const checks = await evaluatePageChecks(page)
    logPassResult(
      name,
      result,
      screenshotPath,
      checks,
      collectors.consoleErrors,
      collectors.pageErrors
    )
    const safetyOk = logSafetyAudit(name, collectors)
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
      !hasForbiddenConsoleError(collectors.consoleErrors) &&
      collectors.pageErrors.length === 0 &&
      safetyOk &&
      !checksFailed
    )
  } finally {
    collectors.detach()
  }
}
