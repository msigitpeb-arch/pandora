import { resolve } from 'node:path'
import { build, preview } from 'vite'
import {
  BOOT_TIMEOUT_MS,
  launchBrowser,
  ONBOARDING_SELECTOR,
  runPass
} from './tauri-boot/boot-helpers.mjs'
import { runSettingsPass } from './tauri-boot/settings-pass.mjs'
import { runTerminalSpawnPass } from './tauri-boot/terminal-spawn-pass.mjs'
import { runEditorOpenPass } from './tauri-boot/editor-open-pass.mjs'

const PREVIEW_PORT = 5175
const CONFIG_PATH = resolve('config/vite.tauri.config.ts')
const SCREENSHOT_CLEAN_PATH = resolve('out/tauri-boot.png')
const SCREENSHOT_RETURNING_PATH = resolve('out/tauri-boot-returning.png')
const SCREENSHOT_ONBOARDING_PATH = resolve('out/tauri-boot-onboarding.png')
const SCREENSHOT_SETTINGS_PATH = resolve('out/tauri-boot-settings.png')

async function runBootPasses(browser, page, url) {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: BOOT_TIMEOUT_MS })
  const cleanOk = await runPass(page, { name: 'clean', screenshotPath: SCREENSHOT_CLEAN_PATH, requireStatusBar: false })

  await page.evaluate(() => {
    window.localStorage.setItem('orca.web.onboarding.v1', JSON.stringify({ flowVersion: 4, closedAt: Date.now(), outcome: 'completed', lastCompletedStep: 5 }))
    window.localStorage.setItem('orca.web.ui.v1', JSON.stringify({ statusBarVisible: true }))
  })
  await page.reload({ waitUntil: 'domcontentloaded', timeout: BOOT_TIMEOUT_MS })
  const returningOk = await runPass(page, { name: 'returning', screenshotPath: SCREENSHOT_RETURNING_PATH, requireStatusBar: true, requireNoOpenDialog: true })
  const settingsOk = await runSettingsPass(page, SCREENSHOT_SETTINGS_PATH)

  await page.evaluate(() => { window.localStorage.removeItem('orca.web.onboarding.v1') })
  await page.reload({ waitUntil: 'domcontentloaded', timeout: BOOT_TIMEOUT_MS })
  const onboardingOk = await runPass(page, { name: 'onboarding', screenshotPath: SCREENSHOT_ONBOARDING_PATH, requireStatusBar: false, readySelector: ONBOARDING_SELECTOR })
  const terminalSpawnOk = await runTerminalSpawnPass(browser, url)
  const editorOpenOk = await runEditorOpenPass(browser, url)

  return cleanOk && returningOk && settingsOk && onboardingOk && terminalSpawnOk && editorOpenOk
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
    if (!(await runBootPasses(browser, page, url))) {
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
