import { createWorktreeViaDialog } from './live-flow-create.mjs'
import { enrichFilesFailure } from './live-flow-diagnostics.mjs'
import { normalizePath, resolveWorktreeOrch } from './live-flow-parallel.mjs'
import {
  assertNoBypassArgs,
  coreCallInPage,
  launchAgentFromMenu,
  selectSidebarWorktree
} from './live-flow-terminal.mjs'

const RESUME_FLAGS = {
  claude: ['--continue', '--resume'],
  opencode: ['--continue', '-c'],
  codex: ['resume'],
  gemini: ['--resume'],
  agy: ['--continue', '--resume']
}

function isShellCommand(command) {
  const lower = String(command ?? '').toLowerCase()
  return lower.includes('powershell') || lower.includes('cmd.exe') || lower.includes('pwsh')
}

function hasResumeFlag(pane, binary) {
  const args = Array.isArray(pane?.args) ? pane.args : []
  const flags = RESUME_FLAGS[binary] ?? ['--continue', '--resume']
  return flags.some((flag) => args.includes(flag))
}

async function listRunningPanesInDir(page, worktreePath) {
  const panes = await coreCallInPage(page, 'pane.list', {}).catch(() => [])
  if (!Array.isArray(panes)) return []
  const target = worktreePath ? normalizePath(worktreePath) : ''
  return panes.filter((p) => p?.status === 'running' && (!target || normalizePath(p.cwd) === target))
}

async function ensureRecoveryWorktree(page, opts) {
  const { worktreeName, repoName, timeoutMs, createDialogTimeoutMs, dismissDialogs, dismissTourPopover } = opts
  let orch = await resolveWorktreeOrch(page, worktreeName)
  if (!orch) {
    await createWorktreeViaDialog(page, {
      worktreeName,
      repoName,
      timeoutMs,
      createDialogTimeoutMs,
      dismissDialogs,
      dismissTourPopover
    })
    orch = await resolveWorktreeOrch(page, worktreeName)
  }
  const worktreePath = orch?.worktree_path ?? ''
  if (!worktreePath) {
    throw new Error(`Worktree "${worktreeName}" missing worktree_path`)
  }
  return worktreePath
}

async function getActiveTerminalTabId(page) {
  for (let i = 0; i < 10; i += 1) {
    const tabId = await page
      .evaluate(() => {
        const activeTab = Array.from(
          document.querySelectorAll('[data-testid="sortable-tab"][data-active="true"]')
        ).find((el) => el.getClientRects().length > 0)
        if (activeTab) return activeTab.getAttribute('data-tab-id')
        const activePane = Array.from(document.querySelectorAll('[data-terminal-tab-id]')).find(
          (el) => el.getClientRects().length > 0 && getComputedStyle(el).opacity !== '0'
        )
        return activePane?.getAttribute('data-terminal-tab-id') ?? null
      })
      .catch(() => null)
    if (tabId) return tabId
    await page.waitForTimeout(150)
  }
  return null
}

async function launchRecoveryAgents(page, opts) {
  const { agentIds, worktreeName, timeoutMs, dismissDialogs } = opts
  const entries = []
  for (const agentId of agentIds) {
    const launched = await launchAgentFromMenu(page, { agentId, worktreeName, timeoutMs, dismissDialogs })
    const tabId = await getActiveTerminalTabId(page)
    if (!tabId) {
      throw new Error(`Could not resolve active tab id after launching "${agentId}"`)
    }
    entries.push({
      agentId: agentId.toLowerCase(),
      binary: launched.meta.binary,
      pane: launched.pane,
      tabId
    })
  }
  return entries
}

async function readWorktreeTabIds(page, worktreeName, timeoutMs) {
  await selectSidebarWorktree(page, worktreeName, timeoutMs, 600)
  await page.locator(`[data-rendered-active-worktree-id*="${worktreeName}"]`).first().waitFor({
    state: 'attached',
    timeout: timeoutMs
  })
  const slots = page.locator('[data-tab-strip-slot]')
  await slots.first().waitFor({ state: 'visible', timeout: timeoutMs })
  return slots.evaluateAll((els) =>
    els
      .filter((el) => el.getClientRects().length > 0)
      .map((el) => el.getAttribute('data-tab-strip-slot'))
      .filter(Boolean)
  )
}

async function waitForNewCorePid(page, oldPid, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  let lastError = 'no status response'
  while (Date.now() < deadline) {
    try {
      const status = await coreCallInPage(page, 'status', {})
      if (status && typeof status.pid === 'number' && status.pid > 0 && status.pid !== oldPid) {
        return status.pid
      }
      lastError = `pid=${status?.pid ?? 'none'}`
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err)
    }
    await page.waitForTimeout(300)
  }
  throw new Error(`Timed out waiting for core_started with new pid (oldPid=${oldPid}, last=${lastError})`)
}

function findMatchingResumedPane(entry, newRunning, claimedNewIds) {
  const expectedCwd = normalizePath(entry.pane.cwd)
  return newRunning.find((p) => {
    if (claimedNewIds.has(p.id)) return false
    if (expectedCwd && normalizePath(p.cwd) !== expectedCwd) return false
    if (isShellCommand(p.command)) return false
    const cmd = String(p.command ?? '').toLowerCase()
    return (!entry.binary || cmd.includes(entry.binary)) && hasResumeFlag(p, entry.binary)
  })
}

async function tabHasRestartOverlay(page, tabId, timeoutMs) {
  if (!tabId) return false
  const slot = page.locator(`[data-tab-strip-slot="${tabId}"]`).first()
  await slot.waitFor({ state: 'visible', timeout: timeoutMs })
  await slot.click()
  await page.waitForTimeout(200)
  return page
    .locator('[role="alert"] button')
    .filter({ hasText: /^Restart$/i })
    .first()
    .isVisible()
    .catch(() => false)
}

async function waitForPaneRecoveries(page, entries, oldPaneIds, worktreePath, timeoutMs, recoveryTimeoutMs) {
  const deadline = Date.now() + recoveryTimeoutMs
  const outcomes = new Map()
  const claimedNewIds = new Set()
  while (Date.now() < deadline) {
    const running = await listRunningPanesInDir(page, worktreePath)
    const newRunning = running.filter((p) => !oldPaneIds.has(p.id))
    for (const entry of entries) {
      if (outcomes.has(entry.pane.id)) continue
      const resumed = findMatchingResumedPane(entry, newRunning, claimedNewIds)
      if (resumed) {
        assertNoBypassArgs(resumed)
        claimedNewIds.add(resumed.id)
        outcomes.set(entry.pane.id, `resumed(pane ${resumed.id})`)
      } else if (await tabHasRestartOverlay(page, entry.tabId, timeoutMs)) {
        outcomes.set(entry.pane.id, 'overlay')
      }
    }
    if (outcomes.size === entries.length) {
      return entries.map((e) => `${e.agentId}:${outcomes.get(e.pane.id)}`)
    }
    await page.waitForTimeout(400)
  }
  const missing = entries.filter((e) => !outcomes.has(e.pane.id)).map((e) => `${e.agentId}(${e.pane.id})`)
  throw new Error(`Timed out waiting for recovery of: ${missing.join(', ')}`)
}

async function verifyTabsSurviveRestart(page, opts) {
  const { worktreeName, worktreePath, beforeTabIds, entries, oldPaneIds, timeoutMs, recoveryTimeoutMs } = opts
  const afterTabIds = await readWorktreeTabIds(page, worktreeName, timeoutMs)
  const afterSet = new Set(afterTabIds)
  const missingTabs = beforeTabIds.filter((id) => !afterSet.has(id))
  if (missingTabs.length > 0) {
    throw new Error(`Tabs disappeared after core restart: ${missingTabs.join(', ')}`)
  }
  return waitForPaneRecoveries(page, entries, oldPaneIds, worktreePath, timeoutMs, recoveryTimeoutMs)
}

async function restartCoreAndWait(page, recoveryTimeoutMs) {
  const statusBefore = await coreCallInPage(page, 'status', {})
  const oldPid = statusBefore?.pid
  if (typeof oldPid !== 'number' || oldPid <= 0) {
    throw new Error(`Invalid core pid from status RPC: ${JSON.stringify(statusBefore)}`)
  }
  process.kill(oldPid)
  const newPid = await waitForNewCorePid(page, oldPid, recoveryTimeoutMs)
  return { oldPid, newPid }
}

export async function runLiveCoreRestartStep(page, opts) {
  const { agent1Id, agent2Id, agent3Id, worktreeName = 'live-wt-k', timeoutMs, dismissDialogs } = opts
  const recoveryTimeoutMs = Math.max(timeoutMs, 30_000)
  let worktreePath = ''
  try {
    worktreePath = await ensureRecoveryWorktree(page, { ...opts, worktreeName })
    const entries = await launchRecoveryAgents(page, {
      agentIds: [agent1Id, agent2Id, agent3Id],
      worktreeName,
      timeoutMs,
      dismissDialogs
    })
    const beforeTabIds = await readWorktreeTabIds(page, worktreeName, timeoutMs)
    const preRestartRunning = await listRunningPanesInDir(page, worktreePath)
    const oldPaneIds = new Set([...entries.map((e) => e.pane.id), ...preRestartRunning.map((p) => p.id)])
    const { oldPid, newPid } = await restartCoreAndWait(page, recoveryTimeoutMs)
    const summary = await verifyTabsSurviveRestart(page, {
      worktreeName,
      worktreePath,
      beforeTabIds,
      entries,
      oldPaneIds,
      timeoutMs,
      recoveryTimeoutMs
    })
    return `pid ${oldPid}->${newPid} ${summary.join(' ')} tabs=${beforeTabIds.length} ${worktreeName}=kept`
  } catch (err) {
    throw await enrichFilesFailure(err, page, worktreePath)
  }
}
