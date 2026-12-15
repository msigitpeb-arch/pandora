function coreCallInPage(page, method, params = {}) {
  return page.evaluate(
    ({ m, p }) => window.__TAURI_INTERNALS__.invoke('core_call', { method: m, params: p }),
    { m: method, p: params }
  )
}

function matchesWorktreeName(orch, name) {
  return (
    orch?.name === name ||
    orch?.slug === name ||
    (typeof orch?.worktree_path === 'string' && orch.worktree_path.includes(name))
  )
}

async function cleanupPreviousRun(page, repoPath, names) {
  const projects = await coreCallInPage(page, 'project.list', {}).catch(() => [])
  if (Array.isArray(projects)) {
    for (const project of projects) {
      const orches = await coreCallInPage(page, 'orch.list', { project_id: project.id }).catch(() => [])
      if (!Array.isArray(orches)) continue
      for (const orch of orches) {
        if (names.some((name) => matchesWorktreeName(orch, name)) && orch?.id !== undefined) {
          await coreCallInPage(page, 'orch.remove', { id: orch.id, force: true }).catch(() => {})
        }
      }
    }
  }
  const sep = repoPath.includes('\\') && !repoPath.includes('/') ? '\\' : '/'
  const helloPath = `${repoPath.replace(/[\\/]+$/, '')}${sep}hello.txt`
  await coreCallInPage(page, 'fs.delete', { targetPath: helloPath, recursive: false }).catch(() => {})
}

async function waitUntilEnabled(page, locator, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (!(await locator.isDisabled().catch(() => true))) return true
    await page.waitForTimeout(150)
  }
  return false
}

async function openCreateDialog(
  page,
  { repoName, timeoutMs, createDialogTimeoutMs, dismissTourPopover }
) {
  const sidebar = page.locator('[data-contextual-tour-target="workspace-list"]').first()
  await sidebar.getByText(repoName, { exact: false }).first().hover().catch(() => {})
  const sidebarBtn = page.getByRole('button', { name: /^Create new worktree for / }).first()
  const hasSidebar = await sidebarBtn
    .waitFor({ state: 'visible', timeout: 5_000 })
    .then(() => true)
    .catch(() => false)
  if (hasSidebar) {
    await sidebarBtn.hover().catch(() => {})
    await sidebarBtn.click().catch(() => sidebarBtn.click({ force: true }))
  } else {
    const startBtn = page.getByRole('button', { name: 'Create worktree' }).first()
    await startBtn.waitFor({ state: 'visible', timeout: timeoutMs })
    await startBtn.click()
  }
  await dismissTourPopover(page)
  const nameInput = page.locator('[role="dialog"] input[placeholder^="Type a name"]').first()
  await nameInput.waitFor({ state: 'visible', timeout: createDialogTimeoutMs })
  await dismissTourPopover(page)
  const dialog = page.locator('[role="dialog"]').filter({ has: nameInput }).last()
  return { dialog, nameInput }
}

async function clickBlankTerminalOption(page, timeoutMs) {
  const menu = page.locator('[role="menu"]').last()
  const opened = await menu
    .waitFor({ state: 'visible', timeout: Math.min(timeoutMs, 5_000) })
    .then(() => true)
    .catch(() => false)
  if (!opened) return false
  const blankOption = menu
    .getByRole('tab', { name: /^Blank Terminal$/i })
    .or(menu.getByRole('menuitem', { name: /^Blank Terminal$/i }))
    .first()
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const visible = await blankOption
      .waitFor({ state: 'visible', timeout: 3_000 })
      .then(() => true)
      .catch(() => false)
    if (!visible) break
    const clicked = await blankOption.click({ timeout: 3_000 }).then(() => true).catch(() => false)
    if (clicked) {
      await menu.waitFor({ state: 'hidden', timeout: 3_000 }).catch(() => {})
      return true
    }
  }
  await page.keyboard.press('Escape').catch(() => {})
  return false
}

async function selectBlankTerminalAgent(page, dialog, timeoutMs) {
  const trigger = dialog.locator('button[data-agent-launch-picker-trigger="true"]').first()
  const visible = await trigger
    .waitFor({ state: 'visible', timeout: Math.min(timeoutMs, 5_000) })
    .then(() => true)
    .catch(() => false)
  if (!visible) return false
  const initialLabel = (await trigger.getAttribute('aria-label').catch(() => '')) ?? ''
  if (/Blank Terminal/i.test(initialLabel)) return true
  if (!(await waitUntilEnabled(page, trigger, Math.min(timeoutMs, 8_000)))) return false
  await trigger.click()
  return clickBlankTerminalOption(page, timeoutMs)
}

async function submitCreateDialog(page, dialog, nameInput, timeoutMs) {
  const submitBtn = dialog.getByRole('button', { name: /^Create(\s|$)/ }).first()
  const visible = await submitBtn
    .waitFor({ state: 'visible', timeout: Math.min(timeoutMs, 5_000) })
    .then(() => true)
    .catch(() => false)
  if (visible && (await waitUntilEnabled(page, submitBtn, 5_000))) {
    const clicked = await submitBtn.click({ timeout: 5_000 }).then(() => true).catch(() => false)
    if (clicked) return 'button'
  }
  await nameInput.focus()
  await page.keyboard.press('Control+Enter')
  return 'Control+Enter'
}

async function cleanupUnexpectedAgentPanes(page, beforePaneIds) {
  await page.waitForTimeout(1_000)
  const statusRows = await coreCallInPage(page, 'agent.status_list', {}).catch(() => [])
  const agentPaneIds = new Set(
    Array.isArray(statusRows) ? statusRows.map((r) => r.pane_id).filter(Boolean) : []
  )
  const panes = await coreCallInPage(page, 'pane.list', {}).catch(() => [])
  if (!Array.isArray(panes)) return 0
  let removed = 0
  for (const pane of panes) {
    if (!pane?.id || beforePaneIds.has(pane.id)) continue
    const cmd = typeof pane.command === 'string' ? pane.command.toLowerCase() : ''
    const isShell = cmd.includes('powershell') || cmd.includes('pwsh') || cmd.includes('cmd.exe')
    if (agentPaneIds.has(pane.id) || (cmd && !isShell)) {
      await coreCallInPage(page, 'pane.remove', { id: pane.id }).catch(() => {})
      removed += 1
    }
  }
  return removed
}

export async function createWorktreeViaDialog(page, opts) {
  const {
    worktreeName,
    repoName,
    timeoutMs,
    createDialogTimeoutMs,
    screenshotPath,
    dismissDialogs,
    dismissTourPopover
  } = opts
  await dismissDialogs(page)
  const { dialog, nameInput } = await openCreateDialog(page, {
    repoName,
    timeoutMs,
    createDialogTimeoutMs,
    dismissTourPopover
  })
  if (screenshotPath) {
    await page.screenshot({ path: screenshotPath })
  }
  const beforePanes = await coreCallInPage(page, 'pane.list', {}).catch(() => [])
  const beforePaneIds = new Set(Array.isArray(beforePanes) ? beforePanes.map((p) => p.id) : [])
  const blankSelected = await selectBlankTerminalAgent(page, dialog, timeoutMs)
  await nameInput.fill(worktreeName)
  const submitMode = await submitCreateDialog(page, dialog, nameInput, timeoutMs)
  const sidebar = page.locator('[data-contextual-tour-target="workspace-list"]').first()
  await sidebar.getByText(worktreeName, { exact: false }).first().waitFor({
    state: 'visible',
    timeout: timeoutMs
  })
  const removedPanes = blankSelected ? 0 : await cleanupUnexpectedAgentPanes(page, beforePaneIds)
  const agentDetail = blankSelected ? 'agent=Blank Terminal' : `agent=default(removed=${removedPanes})`
  return `${agentDetail} submit=${submitMode}`
}

export async function runLiveCreateWorktreeStep(page, opts) {
  await cleanupPreviousRun(page, opts.repoPath, ['live-wt-1', 'live-wt-2'])
  return createWorktreeViaDialog(page, { ...opts, worktreeName: 'live-wt-1' })
}
