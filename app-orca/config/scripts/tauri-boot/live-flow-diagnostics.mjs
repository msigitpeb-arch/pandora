import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { coreCallInPage } from './live-flow-terminal.mjs'

const OUT_DIR = fileURLToPath(new URL('../../../out', import.meta.url))

function sanitizeStepName(stepName) {
  return String(stepName).replace(/[^a-zA-Z0-9._-]+/g, '_')
}

export async function saveFailureScreenshot(page, stepName) {
  const safeName = sanitizeStepName(stepName)
  const shotPath = resolve(OUT_DIR, `live-fail-${safeName}.png`)
  mkdirSync(OUT_DIR, { recursive: true })
  const saved = await page
    .screenshot({ path: shotPath })
    .then(() => true)
    .catch(() => false)
  return saved ? `out/live-fail-${safeName}.png` : null
}

export async function runLiveStep(page, results, name, fn) {
  try {
    const detail = await fn()
    results.push({ name, status: 'PASS', detail: detail ?? '' })
  } catch (err) {
    const shot = await saveFailureScreenshot(page, name)
    const base = err instanceof Error ? err.message : String(err)
    const detail = shot ? `${base} | screenshot=${shot}` : base
    results.push({ name, status: 'FAIL', detail })
  }
}

async function readSourceControlEntries(page) {
  return page
    .evaluate(() => {
      const els = Array.from(document.querySelectorAll('[data-testid="source-control-entry"]'))
      const items = els.map((el) => {
        const path = el.getAttribute('data-source-control-path') ?? '?'
        const area = el.getAttribute('data-source-control-area') ?? '?'
        return el.getClientRects().length > 0 ? `${path}:${area}` : `${path}:${area}(hidden)`
      })
      return `scEntries(${items.length})=[${items.join(', ') || 'none'}]`
    })
    .catch((err) => `scEntries=err(${err instanceof Error ? err.message : String(err)})`)
}

async function readCoreGitStatus(page, worktreePath) {
  if (!worktreePath) return 'git.status=skipped(no-worktree-path)'
  try {
    const res = await coreCallInPage(page, 'git.status', { worktreePath })
    const entries = Array.isArray(res?.entries) ? res.entries : null
    if (!entries) return `git.status=${JSON.stringify(res)}`
    const list = entries.map(
      (e) => `${e.path}(${e.index ?? '.'}${e.worktree ?? '.'}${e.conflicted ? '!' : ''})`
    )
    const shown = list.slice(0, 20).join(', ')
    const suffix = list.length > 20 ? `, ...+${list.length - 20}` : ''
    return `git.status(${list.length})=[${shown ? `${shown}${suffix}` : 'empty'}]`
  } catch (err) {
    return `git.status=err(${err instanceof Error ? err.message : String(err)})`
  }
}

async function readActiveWorktreeUi(page) {
  return page
    .evaluate(() => {
      const sidebar =
        document.querySelector('[data-worktree-sidebar]') ??
        document.querySelector('[data-contextual-tour-target="workspace-list"]')
      const opt =
        sidebar?.querySelector('[role="option"][aria-current="page"]') ??
        sidebar?.querySelector('[data-worktree-card-active="primary"]')?.closest('[data-worktree-id]') ??
        sidebar?.querySelector('[data-worktree-card-active]')?.closest('[data-worktree-id]')
      const sidebarId = opt?.getAttribute('data-worktree-id') ?? 'none'
      const sidebarText = opt
        ? (opt.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 60)
        : 'none'
      const renderedId =
        document
          .querySelector('[data-rendered-active-worktree-id]')
          ?.getAttribute('data-rendered-active-worktree-id') ?? 'none'
      return `title=${JSON.stringify(document.title || '')} sidebarActive=${sidebarId}(${JSON.stringify(sidebarText)}) rendered=${renderedId}`
    })
    .catch((err) => `activeWorktree=err(${err instanceof Error ? err.message : String(err)})`)
}

async function readRightPanelState(page) {
  return page
    .evaluate(() => {
      const openEl = document.querySelector('[data-right-sidebar-open]')
      const open = Boolean(openEl)
      const width = openEl ? Math.round(openEl.getBoundingClientRect().width) : 0
      const tabId =
        document.querySelector('[data-activity-item-id][aria-current="page"]')?.getAttribute(
          'data-activity-item-id'
        ) ?? null
      const overflowActive = Boolean(
        document.querySelector('[data-activity-overflow-trigger][data-holds-active-tab]')
      )
      const headerTitle =
        document.querySelector('[data-right-sidebar-panel-column] span.uppercase')?.textContent?.trim() ??
        null
      const tab = tabId ?? (overflowActive ? `overflow:${headerTitle ?? '?'}` : headerTitle ?? 'none')
      return `rightPanel=${open ? `open(${width}px)` : 'closed'} activeTab=${tab}`
    })
    .catch((err) => `rightPanel=err(${err instanceof Error ? err.message : String(err)})`)
}

export async function enrichFilesFailure(err, page, worktreePath) {
  const base = err instanceof Error ? err.message : String(err)
  const [sc, git, active, panel] = await Promise.all([
    readSourceControlEntries(page),
    readCoreGitStatus(page, worktreePath),
    readActiveWorktreeUi(page),
    readRightPanelState(page)
  ])
  return new Error(`${base} | ${sc} | ${git} | ${active} | ${panel}`)
}
