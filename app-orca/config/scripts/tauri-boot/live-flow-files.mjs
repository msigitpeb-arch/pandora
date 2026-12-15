import { enrichFilesFailure } from './live-flow-diagnostics.mjs'

function coreCallInPage(page, method, params = {}) {
  return page.evaluate(
    ({ m, p }) => window.__TAURI_INTERNALS__.invoke('core_call', { method: m, params: p }),
    { m: method, p: params }
  )
}

async function selectWorktree(page, worktreeName, timeoutMs) {
  const sidebar = page.locator('[data-contextual-tour-target="workspace-list"]').first()
  const inSidebar = sidebar.getByText(worktreeName, { exact: false }).first()
  const row =
    (await inSidebar.count().catch(() => 0)) > 0
      ? inSidebar
      : page.getByText(worktreeName, { exact: false }).first()
  await row.waitFor({ state: 'visible', timeout: timeoutMs })
  await row.click()
  await page.waitForTimeout(1_000)
}

async function resolveWorktreePath(page, worktreeName) {
  const projects = await coreCallInPage(page, 'project.list', {})
  if (!Array.isArray(projects)) {
    throw new Error('project.list returned non-array')
  }
  for (const project of projects) {
    const orches = await coreCallInPage(page, 'orch.list', { project_id: project.id }).catch(() => [])
    if (!Array.isArray(orches)) continue
    const match = orches.find(
      (o) =>
        o?.name === worktreeName ||
        o?.slug === worktreeName ||
        (typeof o?.worktree_path === 'string' && o.worktree_path.includes(worktreeName))
    )
    if (match?.worktree_path) {
      return match.worktree_path
    }
  }
  throw new Error(`Could not resolve worktree path for "${worktreeName}"`)
}

async function ensureRightSidebarOpen(page, timeoutMs) {
  const openCount = await page.locator('[data-right-sidebar-open]').count().catch(() => 0)
  if (openCount > 0) return
  const toggle = page
    .locator('button[aria-label*="Toggle right sidebar" i], button[aria-label*="Show panel" i]')
    .first()
  await toggle.waitFor({ state: 'visible', timeout: timeoutMs })
  await toggle.click()
  await page.locator('[data-right-sidebar-open]').first().waitFor({ state: 'visible', timeout: timeoutMs })
}

async function openRightSidebarTab(page, tabId, timeoutMs) {
  const tab = page.locator(`[data-activity-item-id="${tabId}"]`).first()
  await tab.waitFor({ state: 'visible', timeout: timeoutMs })
  await tab.click()
}

async function clickRefreshExplorerIfReady(page) {
  const refreshBtn = page.getByRole('button', { name: 'Refresh Explorer' }).first()
  const visible = await refreshBtn.isVisible().catch(() => false)
  if (!visible) return false
  const disabled = await refreshBtn.isDisabled().catch(() => true)
  if (disabled) return false
  await refreshBtn.click().catch(() => {})
  return true
}

async function waitForExplorerRowWithRecovery(page, explorerRow, timeoutMs) {
  const initialWait = Math.min(timeoutMs, 8_000)
  const foundDirect = await explorerRow
    .waitFor({ state: 'visible', timeout: initialWait })
    .then(() => true)
    .catch(() => false)
  if (foundDirect) return 'direct'

  if (await clickRefreshExplorerIfReady(page)) {
    const foundAfterRefresh = await explorerRow
      .waitFor({ state: 'visible', timeout: Math.min(timeoutMs, 8_000) })
      .then(() => true)
      .catch(() => false)
    if (foundAfterRefresh) return 'refresh-button'
  }

  await openRightSidebarTab(page, 'source-control', timeoutMs)
  await page.waitForTimeout(200)
  await openRightSidebarTab(page, 'explorer', timeoutMs)
  await clickRefreshExplorerIfReady(page)
  await explorerRow.waitFor({ state: 'visible', timeout: timeoutMs })
  return 'reopen-tab'
}

async function waitForMonacoText(page, expected, timeoutMs) {
  const viewLines = page.locator('.monaco-editor .view-lines').first()
  await viewLines.waitFor({ state: 'visible', timeout: timeoutMs })
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const text = await viewLines.innerText().catch(() => '')
    if (text.includes(expected)) return
    await page.waitForTimeout(200)
  }
  throw new Error(`Timed out waiting for Monaco editor to contain "${expected}"`)
}

async function waitForEntryDetached(locator, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if ((await locator.count().catch(() => 0)) === 0) return
    await locator.page().waitForTimeout(250)
  }
  throw new Error('Timed out waiting for source-control entry to disappear after commit')
}

async function verifyExplorerAndEditor(page, filePath, timeoutMs) {
  await ensureRightSidebarOpen(page, timeoutMs)
  await openRightSidebarTab(page, 'explorer', timeoutMs)
  await coreCallInPage(page, 'fs.write_file', { filePath, content: 'hello' })
  const explorerRow = page.locator('[data-file-explorer-row]').filter({ hasText: 'hello.txt' }).first()
  const recovery = await waitForExplorerRowWithRecovery(page, explorerRow, timeoutMs)
  await explorerRow.click()
  await waitForMonacoText(page, 'hello', timeoutMs)
  return recovery
}

async function hoverAndClickStage(row, timeoutMs) {
  await row.hover()
  const stageBtn = row.locator('button[aria-label="Stage"]').first()
  const waitMs = Math.min(timeoutMs, 5_000)
  const visible = await stageBtn
    .waitFor({ state: 'visible', timeout: waitMs })
    .then(() => true)
    .catch(() => false)
  if (!visible) {
    throw new Error('Stage button not visible after hovering hello.txt row')
  }
  await stageBtn.click({ timeout: waitMs })
}

async function verifySourceControlStageAndCommit(page, worktreePath, timeoutMs) {
  await openRightSidebarTab(page, 'source-control', timeoutMs)
  const untrackedRow = page
    .locator('[data-testid="source-control-entry"][data-source-control-path="hello.txt"]')
    .first()
  await untrackedRow.waitFor({ state: 'visible', timeout: timeoutMs })
  const area = await untrackedRow.getAttribute('data-source-control-area')
  if (area !== 'untracked') {
    throw new Error(`Expected hello.txt area="untracked", got "${area}"`)
  }
  await hoverAndClickStage(untrackedRow, timeoutMs)
  const stagedRow = page
    .locator(
      '[data-testid="source-control-entry"][data-source-control-path="hello.txt"][data-source-control-area="staged"]'
    )
    .first()
  await stagedRow.waitFor({ state: 'visible', timeout: timeoutMs })
  await coreCallInPage(page, 'git.commit', { worktreePath, message: 'live test hello' })
  await waitForEntryDetached(
    page.locator('[data-testid="source-control-entry"][data-source-control-path="hello.txt"]'),
    timeoutMs
  )
}

export async function runLiveFilesAndChangesStep(page, { worktreeName, timeoutMs, dismissDialogs }) {
  let worktreePath = null
  try {
    await dismissDialogs(page)
    await selectWorktree(page, worktreeName, timeoutMs)
    worktreePath = await resolveWorktreePath(page, worktreeName)
    const sep = worktreePath.includes('\\') && !worktreePath.includes('/') ? '\\' : '/'
    const filePath = `${worktreePath.replace(/[\\/]+$/, '')}${sep}hello.txt`
    const recovery = await verifyExplorerAndEditor(page, filePath, timeoutMs)
    await verifySourceControlStageAndCommit(page, worktreePath, timeoutMs)
    return `file=${filePath} staged+committed (explorer=${recovery})`
  } catch (err) {
    if (!worktreePath) {
      worktreePath = await resolveWorktreePath(page, worktreeName).catch(() => null)
    }
    throw await enrichFilesFailure(err, page, worktreePath)
  }
}
