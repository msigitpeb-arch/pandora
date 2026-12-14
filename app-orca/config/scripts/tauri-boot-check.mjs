import { resolve } from 'node:path'
import { chromium } from 'playwright-core'
import { build, preview } from 'vite'

const PREVIEW_PORT = 5175
const BOOT_TIMEOUT_MS = 20_000
const CONFIG_PATH = resolve('config/vite.tauri.config.ts')
const SCREENSHOT_PATH = resolve('out/tauri-boot.png')
const SHELL_SELECTOR = '[data-app-rail-item]'
const ALERT_SELECTOR = '#root [role="alert"]'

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

async function waitForBootOutcome(page) {
  const deadline = Date.now() + BOOT_TIMEOUT_MS
  while (Date.now() < deadline) {
    const alertCount = await page.locator(ALERT_SELECTOR).count()
    if (alertCount > 0) {
      const alertText = await page.locator(ALERT_SELECTOR).first().innerText()
      return { status: 'alert', alertText }
    }
    const shellVisible = await page
      .locator(SHELL_SELECTOR)
      .first()
      .isVisible()
      .catch(() => false)
    if (shellVisible) {
      return { status: 'ready', alertText: null }
    }
    await page.waitForTimeout(200)
  }
  return { status: 'timeout', alertText: null }
}

function printSummary(result, consoleErrors, pageErrors) {
  console.log(`tauri-boot-check status=${result.status} screenshot=${SCREENSHOT_PATH}`)
  console.log(`consoleErrors=${consoleErrors.length} pageErrors=${pageErrors.length}`)
  for (const err of consoleErrors) {
    console.error(`[console.error] ${err}`)
  }
  for (const err of pageErrors) {
    console.error(`[pageerror] ${err}`)
  }
  if (result.alertText) {
    console.error(`[alert] ${result.alertText}`)
  }
}

async function main() {
  await build({ configFile: CONFIG_PATH, logLevel: 'warn' })
  const server = await preview({
    configFile: CONFIG_PATH,
    preview: { host: '127.0.0.1', port: PREVIEW_PORT, strictPort: true }
  })

  const consoleErrors = []
  const pageErrors = []
  let browser = null

  try {
    browser = await launchBrowser()
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text())
    })
    page.on('pageerror', (err) => {
      pageErrors.push(err.stack ?? err.message)
    })

    const url = `http://127.0.0.1:${PREVIEW_PORT}/tauri-index.html`
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: BOOT_TIMEOUT_MS })
    const result = await waitForBootOutcome(page)
    await page.screenshot({ path: SCREENSHOT_PATH })
    printSummary(result, consoleErrors, pageErrors)

    const hasBoundaryCrash = consoleErrors.some((msg) =>
      msg.includes('render crash contained by boundary')
    )
    if (result.status !== 'ready' || hasBoundaryCrash || pageErrors.length > 0) {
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
