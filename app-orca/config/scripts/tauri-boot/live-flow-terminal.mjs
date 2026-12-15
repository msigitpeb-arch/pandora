export const BYPASS_FLAGS = [
  '--dangerously-skip-permissions',
  '--yolo',
  '--full-auto',
  '--dangerously-bypass-approvals-and-sandbox',
  '--approval-mode=yolo'
]

export const AGENT_META = {
  claude: { label: 'Claude', binary: 'claude' },
  codex: { label: 'Codex', binary: 'codex' },
  gemini: { label: 'Gemini', binary: 'gemini' },
  opencode: { label: 'OpenCode', binary: 'opencode' },
  agy: { label: 'Antigravity', binary: 'agy' },
  antigravity: { label: 'Antigravity', binary: 'agy' }
}

export function coreCallInPage(page, method, params = {}) {
  return page.evaluate(
    ({ m, p }) => window.__TAURI_INTERNALS__.invoke('core_call', { method: m, params: p }),
    { m: method, p: params }
  )
}

function screenHasLine(screen, expected) {
  const raw =
    typeof screen === 'string'
      ? screen
      : Array.isArray(screen?.lines)
        ? screen.lines.join('\n')
        : String(screen?.screen ?? screen?.text ?? screen?.content ?? '')
  return raw.split(/\r?\n/).some((line) => line.trim() === expected)
}

async function waitForNewPane(page, beforeIds, predicate, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const panes = await coreCallInPage(page, 'pane.list', {})
    const match = Array.isArray(panes)
      ? panes.find((p) => !beforeIds.has(p.id) && predicate(p))
      : null
    if (match) return match
    await page.waitForTimeout(250)
  }
  throw new Error('Timed out waiting for new pane in pane.list')
}

async function waitForPaneScreenLine(page, paneId, expected, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const screen = await coreCallInPage(page, 'pane.screen', { id: paneId }).catch(() => null)
    if (screen && screenHasLine(screen, expected)) return
    await page.waitForTimeout(250)
  }
  throw new Error(`Timed out waiting for "${expected}" in pane.screen(${paneId})`)
}

export async function waitForAgentStatus(page, paneId, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const rows = await coreCallInPage(page, 'agent.status_list', {}).catch(() => [])
    if (Array.isArray(rows) && rows.some((row) => row.pane_id === paneId)) return
    await page.waitForTimeout(250)
  }
  throw new Error(`Timed out waiting for pane ${paneId} in agent.status_list`)
}

export function assertNoBypassArgs(pane) {
  const args = Array.isArray(pane?.args) ? pane.args : []
  const argsStr = args.join(' ')
  const foundBypass = BYPASS_FLAGS.find((flag) => args.includes(flag) || argsStr.includes(flag))
  if (foundBypass || argsStr.includes('--approval-mode yolo')) {
    throw new Error(`Bypass flag detected in agent args: ${argsStr}`)
  }
}

export async function selectSidebarWorktree(page, worktreeName, timeoutMs, settleMs = 1_500) {
  if (!worktreeName) return
  const sidebar = page.locator('[data-contextual-tour-target="workspace-list"]').first()
  const optionRow = sidebar
    .locator('[role="option"][data-worktree-id]')
    .filter({ hasText: worktreeName })
    .first()
  const row =
    (await optionRow.count().catch(() => 0)) > 0
      ? optionRow
      : sidebar.getByText(worktreeName, { exact: false }).first()
  await row.waitFor({ state: 'visible', timeout: timeoutMs })
  await row.click()
  if (settleMs > 0) {
    await page.waitForTimeout(settleMs)
  }
}

async function findVisibleAddTabButton(page, waitMs) {
  const btn = page
    .getByRole('button', { name: 'New tab' })
    .or(page.locator('[data-contextual-tour-target="tab-create-menu"]'))
    .filter({ visible: true })
    .first()
  const visible = await btn
    .waitFor({ state: 'visible', timeout: waitMs })
    .then(() => true)
    .catch(() => false)
  return visible ? btn : null
}

async function clickAddTabButton(page, timeoutMs) {
  let btn = await findVisibleAddTabButton(page, Math.min(timeoutMs, 5_000))
  if (!btn) {
    const activeTab = page.locator('[data-tab-strip-slot]').filter({ visible: true }).first()
    if (await activeTab.isVisible().catch(() => false)) {
      await activeTab.click().catch(() => {})
      await page.waitForTimeout(300)
    }
    btn = await findVisibleAddTabButton(page, timeoutMs)
  }
  if (!btn) {
    throw new Error('Timed out waiting for visible add-tab (+) button')
  }
  await btn.click()
}

function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

async function clickAgentOptionInMenu(page, label, timeoutMs) {
  const pattern = new RegExp(`^${escapeRegex(label)}$|\\b${escapeRegex(label)}\\b`, 'i')
  const menu = page.locator('[role="menu"]').last()
  await menu.waitFor({ state: 'visible', timeout: timeoutMs })

  const candidate = () =>
    menu
      .getByRole('menuitem', { name: pattern })
      .or(menu.locator('[data-agent-launch-row] button').filter({ hasText: pattern }))
      .or(menu.getByRole('option', { name: pattern }))
      .first()

  const visibleNow = await candidate()
    .waitFor({ state: 'visible', timeout: 3_000 })
    .then(() => true)
    .catch(() => false)
  if (!visibleNow) {
    const searchInput = menu.locator('input').first()
    if (await searchInput.isVisible().catch(() => false)) {
      await searchInput.fill(label)
    }
    await candidate().waitFor({ state: 'visible', timeout: timeoutMs })
  }
  await candidate().scrollIntoViewIfNeeded().catch(() => {})
  await candidate().click()
}

export async function openPowerShellTab(page, timeoutMs, predicate = () => true) {
  const before = await coreCallInPage(page, 'pane.list', {})
  const beforeIds = new Set(Array.isArray(before) ? before.map((p) => p.id) : [])

  await clickAddTabButton(page, timeoutMs)

  const psBtn = page.getByRole('button', { name: 'New Terminal: PowerShell' }).first()
  await psBtn.waitFor({ state: 'visible', timeout: timeoutMs })
  await psBtn.click()

  return waitForNewPane(page, beforeIds, predicate, timeoutMs)
}

export async function runLiveTerminalStep(page, { worktreeName, timeoutMs, dismissDialogs }) {
  await dismissDialogs(page)
  await selectSidebarWorktree(page, worktreeName, timeoutMs, 2_000)
  const newPane = await openPowerShellTab(page, timeoutMs)
  const textarea = page.locator('.xterm-helper-textarea').last()
  await textarea.waitFor({ state: 'attached', timeout: timeoutMs })
  await textarea.focus()
  await page.keyboard.type('echo hello-pandora\r')

  await waitForPaneScreenLine(page, newPane.id, 'hello-pandora', timeoutMs)
  await coreCallInPage(page, 'pane.remove', { id: newPane.id }).catch(() => {})
  return `pane=${newPane.id} verified hello-pandora`
}

export async function launchAgentFromMenu(page, { agentId, worktreeName, timeoutMs, dismissDialogs }) {
  const meta = AGENT_META[agentId.toLowerCase()] ?? { label: agentId, binary: agentId.toLowerCase() }
  await dismissDialogs(page)
  await selectSidebarWorktree(page, worktreeName, timeoutMs, 2_000)
  const before = await coreCallInPage(page, 'pane.list', {})
  const beforeIds = new Set(Array.isArray(before) ? before.map((p) => p.id) : [])

  await clickAddTabButton(page, timeoutMs)
  await clickAgentOptionInMenu(page, meta.label, timeoutMs)

  const newPane = await waitForNewPane(
    page,
    beforeIds,
    (p) => {
      if (typeof p.command !== 'string') return false
      const lower = p.command.toLowerCase()
      return !lower.includes('powershell') && !lower.includes('cmd.exe') && lower.includes(meta.binary)
    },
    timeoutMs
  )
  assertNoBypassArgs(newPane)
  await waitForAgentStatus(page, newPane.id, timeoutMs)
  return { meta, pane: newPane }
}

export async function runLiveAgentLaunchStep(
  page,
  { agentId, worktreeName, timeoutMs, dismissDialogs, keepPane = false }
) {
  const { meta, pane } = await launchAgentFromMenu(page, {
    agentId,
    worktreeName,
    timeoutMs,
    dismissDialogs
  })
  if (!keepPane) {
    await coreCallInPage(page, 'pane.remove', { id: pane.id }).catch(() => {})
  }
  return `agent=${meta.binary} pane=${pane.id} no-bypass`
}
