import {
  attachErrorCollectors,
  BOOT_TIMEOUT_MS,
  hasForbiddenConsoleError,
  SHELL_SELECTOR
} from './boot-helpers.mjs'
import { logSafetyAudit } from './safety-audit.mjs'

async function visitSettingsSections(page, settingsShell) {
  const navButtons = settingsShell.locator('aside .space-y-5 button')
  const count = await navButtons.count()
  const visitedSections = []
  let sectionCrash = null

  for (let i = 0; i < count; i += 1) {
    const btn = navButtons.nth(i)
    const label = (await btn.innerText().catch(() => '')).trim()
    if (!label || !(await btn.isVisible().catch(() => false))) {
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

  return { visitedSections, sectionCrash }
}

export async function runSettingsPass(page, screenshotPath) {
  const collectors = attachErrorCollectors(page)
  try {
    await page.keyboard.press('Control+,')
    const settingsShell = page.locator('.settings-view-shell').first()
    await settingsShell.waitFor({ state: 'visible', timeout: BOOT_TIMEOUT_MS })
    await page.waitForTimeout(300)

    const { visitedSections, sectionCrash } = await visitSettingsSections(page, settingsShell)
    await page.screenshot({ path: screenshotPath })
    await page.locator(SHELL_SELECTOR).first().click().catch(() => {})
    await page.waitForTimeout(200)

    console.log(
      `tauri-boot-check[settings] sections=${visitedSections.length} (${visitedSections.join(', ')}) screenshot=${screenshotPath}`
    )
    console.log(
      `errors[settings] consoleErrors=${collectors.consoleErrors.length} pageErrors=${collectors.pageErrors.length}`
    )
    for (const err of collectors.consoleErrors) console.error(`[settings][console.error] ${err}`)
    for (const err of collectors.pageErrors) console.error(`[settings][pageerror] ${err}`)
    if (sectionCrash) {
      console.error(`[settings][crash] section="${sectionCrash.section}"`)
    }

    const safetyOk = logSafetyAudit('settings', collectors)
    return (
      !sectionCrash &&
      visitedSections.length > 0 &&
      !hasForbiddenConsoleError(collectors.consoleErrors) &&
      collectors.pageErrors.length === 0 &&
      safetyOk
    )
  } finally {
    collectors.detach()
  }
}
