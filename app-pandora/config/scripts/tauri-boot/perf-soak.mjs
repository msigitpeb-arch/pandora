import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { closeSettingsIfOpen } from './live-flow-parallel.mjs'
import { coreCallInPage, openPowerShellTab, selectSidebarWorktree } from './live-flow-terminal.mjs'
import { createSampler } from './perf-sampler.mjs'
import { CSV_HEADER, formatCsvRow, round2, summarizeSoak } from './perf-summary.mjs'

const DEFAULT_CDP_URL = 'http://127.0.0.1:9222'
const DEFAULT_OUT_DIR = fileURLToPath(new URL('../../../out/perf', import.meta.url))
const UI_TIMEOUT_MS = 20_000

function parsePositiveNum(raw, fallback, name) {
  if (raw === undefined || String(raw).trim() === '') return fallback
  const n = Number(raw)
  if (!Number.isFinite(n) || n <= 0) {
    throw new Error(`${name} must be a positive number, got "${raw}"`)
  }
  return n
}

function readConfig() {
  const worktree = (process.env.PANDORA_PERF_WORKTREE || '').trim()
  if (!worktree) {
    throw new Error('PANDORA_PERF_WORKTREE env var is required.')
  }
  const rawOut = (process.env.PANDORA_PERF_OUT || '').trim()
  return {
    cdpUrl: (process.env.PANDORA_CDP_URL || DEFAULT_CDP_URL).trim(),
    minutes: parsePositiveNum(process.env.PANDORA_PERF_MINUTES, 60, 'PANDORA_PERF_MINUTES'),
    terminals: Math.floor(
      parsePositiveNum(process.env.PANDORA_PERF_TERMINALS, 10, 'PANDORA_PERF_TERMINALS')
    ),
    intervalSec: parsePositiveNum(
      process.env.PANDORA_PERF_INTERVAL_SEC,
      30,
      'PANDORA_PERF_INTERVAL_SEC'
    ),
    worktree,
    outDir: rawOut ? resolve(rawOut) : DEFAULT_OUT_DIR
  }
}

async function findDevPage(browser) {
  for (const ctx of browser.contexts()) {
    const match = ctx.pages().find((p) => p.url().includes('5174'))
    if (match) return match
  }
  const urls = browser.contexts().flatMap((c) => c.pages().map((p) => p.url()))
  throw new Error(`No CDP page with URL containing "5174" found. Open pages: ${JSON.stringify(urls)}`)
}

async function openTerminalLoops(page, worktree, count) {
  await closeSettingsIfOpen(page, UI_TIMEOUT_MS)
  await selectSidebarWorktree(page, worktree, UI_TIMEOUT_MS, 1_500)

  const paneIds = []
  for (let i = 1; i <= count; i += 1) {
    const pane = await openPowerShellTab(page, UI_TIMEOUT_MS, (p) => p?.status === 'running')
    paneIds.push(pane.id)
    console.log(`[perf-soak] opened tab ${i}/${count} (pane=${pane.id})`)
  }

  await page.waitForTimeout(500)
  for (let i = 0; i < paneIds.length; i += 1) {
    const cmd = `while ($true) { "$(Get-Date -Format o) pane-${i + 1} " + ('x' * 80); Start-Sleep -Milliseconds 100 }\r`
    await coreCallInPage(page, 'pane.write', { id: paneIds[i], data: cmd })
  }
  return paneIds
}

async function stopTerminalLoops(page, paneIds) {
  for (const id of paneIds) {
    await coreCallInPage(page, 'pane.write', { id, data: '\x03' }).catch(() => {})
  }
}

function createStopController() {
  let stopped = false
  let wake = null
  const onSigint = () => {
    if (stopped) return
    stopped = true
    console.log('\n[perf-soak] SIGINT received, finalizing summary...')
    wake?.()
  }
  process.on('SIGINT', onSigint)
  return {
    isStopped: () => stopped,
    sleep(ms) {
      if (stopped || ms <= 0) return Promise.resolve()
      return new Promise((resolveSleep) => {
        const timer = setTimeout(() => {
          wake = null
          resolveSleep()
        }, ms)
        wake = () => {
          clearTimeout(timer)
          wake = null
          resolveSleep()
        }
      })
    },
    dispose() {
      process.off('SIGINT', onSigint)
    }
  }
}

function logSampleLine(sample) {
  console.log(
    `[perf-soak] t=${round2(sample.elapsed_min).toFixed(2)}m total=${round2(sample.total_ws_mb).toFixed(1)}MB ` +
      `(app=${round2(sample.app_ws_mb).toFixed(1)} core=${round2(sample.core_ws_mb).toFixed(1)} ` +
      `webview=${round2(sample.webview_ws_mb).toFixed(1)} shells=${round2(sample.shells_ws_mb).toFixed(1)}) ` +
      `heap=${round2(sample.js_heap_used_mb).toFixed(1)}MB nodes=${sample.dom_nodes} panes=${sample.panes_running}`
  )
}

function printSummary(summary, outDir) {
  console.log('\n--- Pandora perf-soak summary ---')
  console.log(`samples=${summary.sample_count} post_warmup=${summary.post_warmup_samples} out=${outDir}`)
  for (const [key, stat] of Object.entries(summary.memory)) {
    if (!stat) continue
    console.log(`  ${key}: initial=${stat.initial} final=${stat.final} max=${stat.max} MB`)
  }
  console.log(`  slopes_mb_per_min: ${JSON.stringify(summary.slopes_mb_per_min)}`)
  console.log(`  cpu_avg_percent: ${JSON.stringify(summary.cpu_avg_percent)}`)
  console.log(`  leak_suspect=${summary.leak_suspect} dead_panes=${summary.dead_panes.length}`)
}

async function runSamplingLoop(sampler, csvPath, cfg, stop) {
  const samples = []
  const intervalMs = cfg.intervalSec * 1_000
  const endMs = Date.now() + cfg.minutes * 60_000

  while (!stop.isStopped()) {
    const { sample } = await sampler.takeSample()
    samples.push(sample)
    appendFileSync(csvPath, `${formatCsvRow(sample)}\n`)
    logSampleLine(sample)

    const remainingMs = endMs - Date.now()
    if (remainingMs <= 0) break
    await stop.sleep(Math.min(intervalMs, remainingMs))
  }
  return samples
}

async function main() {
  const cfg = readConfig()
  mkdirSync(cfg.outDir, { recursive: true })
  const csvPath = resolve(cfg.outDir, 'samples.csv')
  const summaryPath = resolve(cfg.outDir, 'summary.json')
  writeFileSync(csvPath, `${CSV_HEADER}\n`)

  const browser = await chromium.connectOverCDP(cfg.cdpUrl)
  const page = await findDevPage(browser)
  const cdpSession = await page.context().newCDPSession(page)
  await cdpSession.send('Performance.enable').catch(() => {})

  const stop = createStopController()
  let paneIds = []
  let samples = []
  let sampler = null
  try {
    paneIds = await openTerminalLoops(page, cfg.worktree, cfg.terminals)
    sampler = createSampler(page, cdpSession, paneIds)
    samples = await runSamplingLoop(sampler, csvPath, cfg, stop)
  } finally {
    stop.dispose()
    const summary = summarizeSoak(samples, {
      deadPanes: sampler?.getDeadPaneEvents() ?? [],
      meta: {
        worktree: cfg.worktree,
        terminals: cfg.terminals,
        interval_sec: cfg.intervalSec,
        target_minutes: cfg.minutes,
        interrupted: stop.isStopped(),
        pane_ids: paneIds
      }
    })
    writeFileSync(summaryPath, `${JSON.stringify(summary, null, 2)}\n`)
    printSummary(summary, cfg.outDir)
    await stopTerminalLoops(page, paneIds)
    await cdpSession.detach().catch(() => {})
    await browser.close().catch(() => {})
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
