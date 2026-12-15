const BYPASS_FLAGS = [
  '--dangerously-skip-permissions',
  '--yolo',
  '--full-auto',
  '--dangerously-bypass-approvals-and-sandbox',
  '--approval-mode=yolo'
]

const AGENT_META = {
  claude: { label: 'Claude', binary: 'claude' },
  codex: { label: 'Codex', binary: 'codex' },
  gemini: { label: 'Gemini', binary: 'gemini' },
  opencode: { label: 'OpenCode', binary: 'opencode' },
  agy: { label: 'Antigravity', binary: 'agy' },
  antigravity: { label: 'Antigravity', binary: 'agy' }
}

function coreCallInPage(page, method, params = {}) {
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

async function waitForAgentStatus(page, paneId, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const rows = await coreCallInPage(page, 'agent.status_list', {}).catch(() => [])
    if (Array.isArray(rows) && rows.some((row) => row.pane_id === paneId)) return
    await page.waitForTimeout(250)
  }
  throw new Error(`Timed out waiting for pane ${paneId} in agent.status_list`)
}

async function selectWorktree(page, worktreeName, timeoutMs) {
  if (!worktreeName) return
  const sidebar = page.locator('[data-contextual-tour-target="workspace-list"]').first()
  const inSidebar = sidebar.getByText(worktreeName, { exact: false }).first()
  const row =
    (await inSidebar.count().catch(() => 0)) > 0
      ? inSidebar
      : page.getByText(worktreeName, { exact: false }).first()
  await row.waitFor({ state: 'visible', timeout: timeoutMs })
  await row.click()
  await page.waitForTimeout(2_000)
}

async function clickAddTabButton(page, timeoutMs) {
  const primary = page.getByRole('button', { name: 'New tab' }).first()
  const hasPrimary = await primary
    .waitFor({ state: 'visible', timeout: Math.min(timeoutMs, 5_000) })
    .then(() => true)
    .catch(() => false)
  const btn = hasPrimary
    ? primary
    : page.locator('[data-contextual-tour-target="tab-create-menu"]').first()
  if (!hasPrimary) {
    await btn.waitFor({ state: 'visible', timeout: timeoutMs })
  }
  await btn.click()
}

export async function runLiveTerminalStep(page, { worktreeName, timeoutMs, dismissDialogs }) {
  await dismissDialogs(page)
  await selectWorktree(page, worktreeName, timeoutMs)
  const before = await coreCallInPage(page, 'pane.list', {})
  const beforeIds = new Set(Array.isArray(before) ? before.map((p) => p.id) : [])

  await clickAddTabButton(page, timeoutMs)

  const psBtn = page.getByRole('button', { name: 'New Terminal: PowerShell' }).first()
  await psBtn.waitFor({ state: 'visible', timeout: timeoutMs })
  await psBtn.click()

  const newPane = await waitForNewPane(page, beforeIds, () => true, timeoutMs)
  const textarea = page.locator('.xterm-helper-textarea').last()
  await textarea.waitFor({ state: 'attached', timeout: timeoutMs })
  await textarea.focus()
  await page.keyboard.type('echo hello-pandora\r')

  await waitForPaneScreenLine(page, newPane.id, 'hello-pandora', timeoutMs)
  await coreCallInPage(page, 'pane.remove', { id: newPane.id }).catch(() => {})
  return `pane=${newPane.id} verified hello-pandora`
}

function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export async function runLiveAgentLaunchStep(
  page,
  { agentId, worktreeName, timeoutMs, dismissDialogs }
) {
  const meta = AGENT_META[agentId.toLowerCase()] ?? { label: agentId, binary: agentId.toLowerCase() }
  await dismissDialogs(page)
  await selectWorktree(page, worktreeName, timeoutMs)
  const before = await coreCallInPage(page, 'pane.list', {})
  const beforeIds = new Set(Array.isArray(before) ? before.map((p) => p.id) : [])

  await clickAddTabButton(page, timeoutMs)

  const menuItem = page
    .getByRole('menuitem', { name: new RegExp(escapeRegex(meta.label), 'i') })
    .first()
  await menuItem.waitFor({ state: 'visible', timeout: timeoutMs })
  await menuItem.click()

  const newPane = await waitForNewPane(
    page,
    beforeIds,
    (p) => {
      if (typeof p.command !== 'string') return false
      const lower = p.command.toLowerCase()
      return !lower.includes('powershell') && lower.includes(meta.binary)
    },
    timeoutMs
  )
  const args = Array.isArray(newPane.args) ? newPane.args : []
  const argsStr = args.join(' ')
  const foundBypass = BYPASS_FLAGS.find((flag) => args.includes(flag) || argsStr.includes(flag))
  if (foundBypass || argsStr.includes('--approval-mode yolo')) {
    throw new Error(`Bypass flag detected in agent args: ${argsStr}`)
  }

  await waitForAgentStatus(page, newPane.id, timeoutMs)
  await coreCallInPage(page, 'pane.remove', { id: newPane.id }).catch(() => {})
  return `agent=${meta.binary} pane=${newPane.id} no-bypass`
}
