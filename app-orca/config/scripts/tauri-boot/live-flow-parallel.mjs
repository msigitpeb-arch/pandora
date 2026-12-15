import { createWorktreeViaDialog } from './live-flow-create.mjs'
import {
  AGENT_META,
  assertNoBypassArgs,
  coreCallInPage,
  launchAgentFromMenu,
  selectSidebarWorktree,
  waitForAgentStatus
} from './live-flow-terminal.mjs'

const SIDEBAR_SELECTOR = '[data-contextual-tour-target="workspace-list"]'
const STATUS_INDICATOR_SELECTOR = [
  '[data-worktree-agent-mark-stack]',
  '[role="tree"][aria-label="Agents"]',
  '[data-worktree-card-slot="working"]',
  '[data-worktree-card-slot="monitoring"]',
  '[data-agent-spinner]',
  '[data-worktree-card-status-slot] [data-status-glyph-ink]',
  '[data-worktree-card-status-slot] .bg-emerald-500'
].join(', ')

export function normalizePath(p) {
  return String(p ?? '')
    .replace(/^\\\\\?\\/, '')
    .replace(/\\/g, '/')
    .replace(/\/+$/, '')
    .toLowerCase()
}

export async function resolveWorktreeOrch(page, worktreeName) {
  const projects = await coreCallInPage(page, 'project.list', {})
  if (!Array.isArray(projects)) return null
  for (const project of projects) {
    const orches = await coreCallInPage(page, 'orch.list', { project_id: project.id }).catch(() => [])
    if (!Array.isArray(orches)) continue
    const match = orches.find(
      (o) =>
        o?.name === worktreeName ||
        o?.slug === worktreeName ||
        (typeof o?.worktree_path === 'string' && o.worktree_path.includes(worktreeName))
    )
    if (match) return match
  }
  return null
}

async function findRunningAgentPaneInDir(page, worktreePath, expectedBinary) {
  const targetNorm = normalizePath(worktreePath)
  const [panes, statuses] = await Promise.all([
    coreCallInPage(page, 'pane.list', {}),
    coreCallInPage(page, 'agent.status_list', {})
  ])
  if (!Array.isArray(panes)) return null
  const trackedIds = new Set(Array.isArray(statuses) ? statuses.map((s) => s.pane_id) : [])
  return (
    panes.find((p) => {
      if (p?.status !== 'running') return false
      if (normalizePath(p.cwd) !== targetNorm) return false
      const cmd = typeof p.command === 'string' ? p.command.toLowerCase() : ''
      if (cmd.includes('powershell') || cmd.includes('cmd.exe')) return false
      return trackedIds.has(p.id) || (expectedBinary ? cmd.includes(expectedBinary) : true)
    }) ?? null
  )
}

async function ensureWorktree1AgentPane(page, { agent1Id, timeoutMs, dismissDialogs }) {
  const meta = AGENT_META[agent1Id.toLowerCase()] ?? { label: agent1Id, binary: agent1Id.toLowerCase() }
  const wt1Orch = await resolveWorktreeOrch(page, 'live-wt-1')
  if (wt1Orch?.worktree_path) {
    const existing = await findRunningAgentPaneInDir(page, wt1Orch.worktree_path, meta.binary)
    if (existing) {
      assertNoBypassArgs(existing)
      await waitForAgentStatus(page, existing.id, timeoutMs)
      return { meta, pane: existing, reused: true }
    }
  }
  const launched = await launchAgentFromMenu(page, {
    agentId: agent1Id,
    worktreeName: 'live-wt-1',
    timeoutMs,
    dismissDialogs
  })
  return { ...launched, reused: false }
}

async function verifyBothAgentPanesAlive(page, pane1Id, pane2Id) {
  const [panes, statuses] = await Promise.all([
    coreCallInPage(page, 'pane.list', {}),
    coreCallInPage(page, 'agent.status_list', {})
  ])
  const runningIds = new Set(
    Array.isArray(panes) ? panes.filter((p) => p?.status === 'running').map((p) => p.id) : []
  )
  const statusIds = new Set(Array.isArray(statuses) ? statuses.map((s) => s.pane_id) : [])
  if (!runningIds.has(pane1Id) || !runningIds.has(pane2Id)) {
    throw new Error(`Expected both panes running in pane.list (${pane1Id}, ${pane2Id})`)
  }
  if (!statusIds.has(pane1Id) || !statusIds.has(pane2Id)) {
    throw new Error(`Expected both panes tracked in agent.status_list (${pane1Id}, ${pane2Id})`)
  }
}

async function waitForSidebarAgentIndicator(page, worktreeName, timeoutMs) {
  const row = page
    .locator(SIDEBAR_SELECTOR)
    .first()
    .locator('[role="option"][data-worktree-id]')
    .filter({ hasText: worktreeName })
    .first()
  await row.waitFor({ state: 'visible', timeout: timeoutMs })
  const indicator = row.locator(STATUS_INDICATOR_SELECTOR).first()
  await indicator.waitFor({ state: 'visible', timeout: timeoutMs })
  const markStack = row.locator('[data-worktree-agent-mark-stack]').first()
  return (await markStack.getAttribute('aria-label').catch(() => null)) ?? 'indicator-visible'
}

async function readActiveWorktreeTabs(page, worktreeName, timeoutMs) {
  await selectSidebarWorktree(page, worktreeName, timeoutMs, 800)
  const surface = page.locator(`[data-rendered-active-worktree-id*="${worktreeName}"]`).first()
  await surface.waitFor({ state: 'attached', timeout: timeoutMs })
  const slots = page.locator('[data-tab-strip-slot]')
  await slots.first().waitFor({ state: 'visible', timeout: timeoutMs })
  const tabIds = await slots.evaluateAll((els) =>
    els.map((el) => el.getAttribute('data-tab-strip-slot')).filter(Boolean)
  )
  if (tabIds.length === 0) {
    throw new Error(`Expected visible tabs for "${worktreeName}"`)
  }
  return tabIds
}

export async function closeSettingsIfOpen(page, timeoutMs) {
  const backBtn = page.getByRole('button', { name: /Back to app/i }).first()
  if (!(await backBtn.isVisible().catch(() => false))) return false
  if (await backBtn.isDisabled().catch(() => false)) return false
  await backBtn.click()
  await page.locator('.settings-view-shell').first().waitFor({ state: 'hidden', timeout: timeoutMs }).catch(() => {})
  return true
}

export async function openWorktreeContextMenu(page, name, dismissDialogs) {
  const menu = page.locator('[role="menu"]').last()
  const sidebar = page.locator(SIDEBAR_SELECTOR).first()
  const row = sidebar.locator('[role="option"][data-worktree-id]').filter({ hasText: name }).first()
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await dismissDialogs(page)
    const target = (await row.count().catch(() => 0)) > 0 ? row : page.getByText(name, { exact: false }).first()
    await target.click({ button: 'right' })
    const appeared = await menu
      .waitFor({ state: 'visible', timeout: 3_000 })
      .then(() => true)
      .catch(() => false)
    if (appeared) return menu
    await page.keyboard.press('Escape').catch(() => {})
  }
  throw new Error(`Context menu did not appear for "${name}" after 3 attempts`)
}

export async function deleteWorktreeViaUi(
  page,
  { worktreeName, timeoutMs, screenshotPath, openWorktreeContextMenu }
) {
  await openWorktreeContextMenu(page, worktreeName)
  await page.getByRole('menuitem', { name: 'Delete' }).first().click()
  const confirm = page
    .locator('[role="dialog"] button, [role="alertdialog"] button')
    .filter({ hasText: /^Delete$/i })
    .first()
  await confirm.waitFor({ state: 'visible', timeout: timeoutMs })
  if (screenshotPath) {
    await page.screenshot({ path: screenshotPath })
  }
  await confirm.click()
  const row = page
    .locator(SIDEBAR_SELECTOR)
    .first()
    .locator('[role="option"][data-worktree-id]')
    .filter({ hasText: worktreeName })
    .first()
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if ((await row.count().catch(() => 0)) === 0) return
    const locked = await page
      .getByText(/os error 32|being used by another process/i)
      .first()
      .isVisible()
      .catch(() => false)
    if (locked) {
      throw new Error('worktree folder locked by another process (os error 32)')
    }
    await page.waitForTimeout(250)
  }
  throw new Error(`Worktree "${worktreeName}" still present after delete timeout (${timeoutMs}ms)`)
}

async function cleanupWorktree2Fallback(page) {
  const orch = await resolveWorktreeOrch(page, 'live-wt-2').catch(() => null)
  if (orch?.id !== undefined) {
    await coreCallInPage(page, 'orch.remove', { id: orch.id, force: true }).catch(() => {})
  }
}

export async function runLiveParallelAgentsStep(page, opts) {
  const {
    repoName,
    agent1Id,
    agent2Id,
    timeoutMs,
    createDialogTimeoutMs,
    dismissDialogs,
    dismissTourPopover,
    openWorktreeContextMenu
  } = opts
  let createdWt2 = false
  try {
    const wt1 = await ensureWorktree1AgentPane(page, { agent1Id, timeoutMs, dismissDialogs })
    await createWorktreeViaDialog(page, {
      worktreeName: 'live-wt-2',
      repoName,
      timeoutMs,
      createDialogTimeoutMs,
      dismissDialogs,
      dismissTourPopover
    })
    createdWt2 = true
    const wt2 = await launchAgentFromMenu(page, {
      agentId: agent2Id,
      worktreeName: 'live-wt-2',
      timeoutMs,
      dismissDialogs
    })

    await verifyBothAgentPanesAlive(page, wt1.pane.id, wt2.pane.id)
    const ind1 = await waitForSidebarAgentIndicator(page, 'live-wt-1', timeoutMs)
    const ind2 = await waitForSidebarAgentIndicator(page, 'live-wt-2', timeoutMs)

    const wt1Tabs = await readActiveWorktreeTabs(page, 'live-wt-1', timeoutMs)
    const wt2Tabs = await readActiveWorktreeTabs(page, 'live-wt-2', timeoutMs)
    const wt2Set = new Set(wt2Tabs)
    if (wt1Tabs.some((id) => wt2Set.has(id))) {
      throw new Error(`Worktree tab IDs overlapped: wt1=${wt1Tabs.join(',')} wt2=${wt2Tabs.join(',')}`)
    }
    await readActiveWorktreeTabs(page, 'live-wt-1', timeoutMs)

    await deleteWorktreeViaUi(page, {
      worktreeName: 'live-wt-2',
      timeoutMs,
      openWorktreeContextMenu
    })
    createdWt2 = false
    return `${wt1.meta.binary}(${wt1.pane.id}) + ${wt2.meta.binary}(${wt2.pane.id}) indicators=[${ind1}; ${ind2}] tabs=${wt1Tabs.length}/${wt2Tabs.length} wt2=deleted`
  } finally {
    if (createdWt2) {
      await deleteWorktreeViaUi(page, {
        worktreeName: 'live-wt-2',
        timeoutMs,
        openWorktreeContextMenu
      }).catch(() => cleanupWorktree2Fallback(page))
    }
  }
}
