import {
  attachErrorCollectors,
  BOOT_TIMEOUT_MS,
  hasForbiddenConsoleError,
  SHELL_SELECTOR
} from './boot-helpers.mjs'
import { logSafetyAudit } from './safety-audit.mjs'

const REQUIRED_UNAVAILABLE_SECTIONS = [
  {
    id: 'ssh',
    labelPrefix: 'SSH Hosts',
    expectComingSoonBadge: true,
    expectedTexts: ['Not available in Pandora yet']
  },
  {
    id: 'plugins',
    labelPrefix: 'Plugins',
    expectComingSoonBadge: true,
    expectedTexts: ['Not available in Pandora yet']
  },
  {
    id: 'bots',
    labelPrefix: 'Bots',
    expectComingSoonBadge: true,
    expectedTexts: ['Not available in Pandora yet']
  },
  {
    id: 'accounts',
    labelPrefix: 'AI Provider Accounts',
    expectComingSoonBadge: false,
    expectedTexts: [
      'Signed in through official CLIs',
      'Pandora runs the official CLIs and never stores provider logins. Sign in with claude, codex, agy, or gemini in a terminal.'
    ],
    forbiddenTexts: ['Not available in Pandora yet', 'Managed accounts', 'Coming soon']
  },
  {
    id: 'orca-account',
    labelPrefix: 'Pandora Account',
    expectComingSoonBadge: false,
    expectedTexts: ['Pandora has no cloud account. Everything runs on this computer.'],
    forbiddenTexts: ['Not available in Pandora yet', 'Coming soon']
  }
]

async function verifyComingSoonBadges(btn, sectionLocator, label, required) {
  const errors = []
  const navBadgeCount = await btn
    .locator('[data-slot="badge"][data-variant="comingSoon"]')
    .count()
    .catch(() => 0)
  const headingBadgeCount = await sectionLocator
    .locator('[data-slot="badge"][data-variant="comingSoon"]')
    .count()
    .catch(() => 0)
  if (required.expectComingSoonBadge && (navBadgeCount === 0 || !label.includes('Coming soon'))) {
    errors.push(`section "${required.id}" nav button missing Coming soon badge (label="${label}")`)
  }
  if (!required.expectComingSoonBadge && (navBadgeCount > 0 || label.includes('Coming soon'))) {
    errors.push(`section "${required.id}" nav button should not show Coming soon badge (label="${label}")`)
  }
  if (!required.expectComingSoonBadge && headingBadgeCount > 0) {
    errors.push(`section "${required.id}" heading should not show Coming soon badge`)
  }
  return errors
}

async function verifyRequiredSection(_page, settingsShell, btn, label, required) {
  const sectionLocator = settingsShell.locator(`[data-settings-section="${required.id}"]`)
  const errors = await verifyComingSoonBadges(btn, sectionLocator, label, required)
  const sectionText = await sectionLocator.innerText().catch(() => '')
  for (const expected of required.expectedTexts) {
    if (!sectionText.includes(expected)) {
      errors.push(`section "${required.id}" missing expected notice "${expected}"`)
    }
  }
  for (const forbidden of required.forbiddenTexts ?? []) {
    if (sectionText.includes(forbidden)) {
      errors.push(`section "${required.id}" contains forbidden text "${forbidden}"`)
    }
  }
  return errors
}

async function visitSettingsSections(page, settingsShell) {
  const navButtons = settingsShell.locator('aside .space-y-5 button')
  const count = await navButtons.count()
  const visitedSections = []
  const verifiedUnavailable = new Set()
  const unavailableErrors = []
  let sectionCrash = null

  for (let i = 0; i < count; i += 1) {
    const btn = navButtons.nth(i)
    const label = (await btn.innerText().catch(() => '')).trim().replace(/\s+/g, ' ')
    if (!label || !(await btn.isVisible().catch(() => false))) {
      continue
    }
    await btn.scrollIntoViewIfNeeded().catch(() => {})
    await btn.evaluate((el) => el.click())
    await page.waitForTimeout(150)
    visitedSections.push(label)

    const required = REQUIRED_UNAVAILABLE_SECTIONS.find((entry) =>
      label.startsWith(entry.labelPrefix)
    )
    if (required) {
      verifiedUnavailable.add(required.id)
      const errors = await verifyRequiredSection(page, settingsShell, btn, label, required)
      unavailableErrors.push(...errors)
    }

    const bodyText = await page.evaluate(() => document.body.innerText || '')
    if (
      bodyText.includes('This page hit an error') ||
      bodyText.includes('render crash contained by boundary')
    ) {
      sectionCrash = { section: label }
      break
    }
  }

  const missingUnavailable = REQUIRED_UNAVAILABLE_SECTIONS.map((s) => s.id).filter(
    (id) => !verifiedUnavailable.has(id)
  )
  return { visitedSections, sectionCrash, verifiedUnavailable, missingUnavailable, unavailableErrors }
}

export async function runSettingsPass(page, screenshotPath) {
  const collectors = attachErrorCollectors(page)
  try {
    await page.keyboard.press('Control+,')
    const settingsShell = page.locator('.settings-view-shell').first()
    await settingsShell.waitFor({ state: 'visible', timeout: BOOT_TIMEOUT_MS })
    await page.waitForTimeout(300)

    const {
      visitedSections,
      sectionCrash,
      verifiedUnavailable,
      missingUnavailable,
      unavailableErrors
    } = await visitSettingsSections(page, settingsShell)
    await page.screenshot({ path: screenshotPath })
    await page.locator(SHELL_SELECTOR).first().click().catch(() => {})
    await page.waitForTimeout(200)

    console.log(
      `tauri-boot-check[settings] sections=${visitedSections.length} (${visitedSections.join(', ')}) screenshot=${screenshotPath}`
    )
    console.log(
      `tauri-boot-check[settings][unavailable] verified=${[...verifiedUnavailable].join(',')} missing=${missingUnavailable.join(',') || 'none'} errors=${unavailableErrors.length}`
    )
    console.log(
      `errors[settings] consoleErrors=${collectors.consoleErrors.length} pageErrors=${collectors.pageErrors.length}`
    )
    for (const err of unavailableErrors) console.error(`[settings][unavailable] ${err}`)
    for (const err of collectors.consoleErrors) console.error(`[settings][console.error] ${err}`)
    for (const err of collectors.pageErrors) console.error(`[settings][pageerror] ${err}`)
    if (sectionCrash) {
      console.error(`[settings][crash] section="${sectionCrash.section}"`)
    }

    const safetyOk = logSafetyAudit('settings', collectors)
    return (
      !sectionCrash &&
      visitedSections.length > 0 &&
      missingUnavailable.length === 0 &&
      unavailableErrors.length === 0 &&
      !hasForbiddenConsoleError(collectors.consoleErrors) &&
      collectors.pageErrors.length === 0 &&
      safetyOk
    )
  } finally {
    collectors.detach()
  }
}
