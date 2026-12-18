import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  buildTicksByPid,
  classifyProcesses,
  collectDescendants,
  computeCpuPercent,
  computeGroupDeltaTicks,
  CSV_HEADER,
  formatCsvRow,
  linearRegressionSlope,
  summarizeSoak,
  sumWorkingSetMb
} from './perf-summary.mjs'

const MB = 1024 * 1024

function makeSample(elapsedMin, overrides = {}) {
  const app = overrides.app_ws_mb ?? 50
  const core = overrides.core_ws_mb ?? 30
  const webview = overrides.webview_ws_mb ?? 300
  const shells = overrides.shells_ws_mb ?? 200
  return {
    ts: `2026-12-15T10:${String(Math.floor(elapsedMin)).padStart(2, '0')}:00.000Z`,
    elapsed_min: elapsedMin,
    app_ws_mb: app,
    core_ws_mb: core,
    webview_ws_mb: webview,
    shells_ws_mb: shells,
    total_ws_mb: overrides.total_ws_mb ?? app + core + webview + shells,
    app_cpu: overrides.app_cpu ?? 1,
    core_cpu: overrides.core_cpu ?? 2,
    webview_cpu: overrides.webview_cpu ?? 5,
    shells_cpu: overrides.shells_cpu ?? 4,
    js_heap_used_mb: overrides.js_heap_used_mb ?? 80,
    dom_nodes: overrides.dom_nodes ?? 1200,
    panes_running: overrides.panes_running ?? 10,
    hasCpuDelta: overrides.hasCpuDelta ?? elapsedMin > 0
  }
}

describe('collectDescendants and classifyProcesses', () => {
  it('traverses multi-level descendants and separates app, core, webview, and shells', () => {
    const procs = [
      { ProcessId: 10, ParentProcessId: 1, Name: 'explorer.exe', WorkingSetSize: 10 * MB },
      { ProcessId: 100, ParentProcessId: 10, Name: 'pandora-app.exe', WorkingSetSize: 80 * MB },
      { ProcessId: 200, ParentProcessId: 100, Name: 'pandora-core.exe', WorkingSetSize: 40 * MB },
      { ProcessId: 300, ParentProcessId: 100, Name: 'msedgewebview2.exe', WorkingSetSize: 150 * MB },
      { ProcessId: 301, ParentProcessId: 300, Name: 'msedgewebview2.exe', WorkingSetSize: 200 * MB },
      { ProcessId: 400, ParentProcessId: 200, Name: 'powershell.exe', WorkingSetSize: 50 * MB },
      { ProcessId: 401, ParentProcessId: 400, Name: 'conhost.exe', WorkingSetSize: 12 * MB },
      { ProcessId: 402, ParentProcessId: 200, Name: 'OpenConsole.exe', WorkingSetSize: 18 * MB },
      { ProcessId: 403, ParentProcessId: 200, Name: 'pwsh.exe', WorkingSetSize: 60 * MB },
      { ProcessId: 404, ParentProcessId: 200, Name: 'cmd.exe', WorkingSetSize: 5 * MB },
      { ProcessId: 900, ParentProcessId: 10, Name: 'powershell.exe', WorkingSetSize: 99 * MB },
      { ProcessId: 901, ParentProcessId: 10, Name: 'msedgewebview2.exe', WorkingSetSize: 99 * MB }
    ]

    const result = classifyProcesses(procs, 200)
    assert.equal(result.appPid, 100)
    assert.equal(result.corePid, 200)
    assert.deepEqual(result.groups.webview.map((p) => p.ProcessId), [300, 301])
    assert.deepEqual(
      result.groups.shells.map((p) => p.ProcessId).sort((a, b) => a - b),
      [400, 401, 402, 403, 404]
    )
    assert.equal(sumWorkingSetMb(result.groups.webview), 350)
    assert.equal(sumWorkingSetMb(result.groups.shells), 145)
  })

  it('supports pandora.exe name and guards against ParentProcessId cycles', () => {
    const procs = [
      { ProcessId: 10, ParentProcessId: 12, Name: 'pandora.exe', WorkingSetSize: 50 * MB },
      { ProcessId: 11, ParentProcessId: 10, Name: 'msedgewebview2.exe', WorkingSetSize: 100 * MB },
      { ProcessId: 12, ParentProcessId: 11, Name: 'msedgewebview2.exe', WorkingSetSize: 50 * MB }
    ]

    const descendants = collectDescendants(procs, 10)
    assert.deepEqual(descendants.map((p) => p.ProcessId), [11, 12])
    const result = classifyProcesses(procs, null)
    assert.equal(result.appPid, 10)
    assert.equal(result.groups.webview.length, 2)
  })
})

describe('computeCpuPercent and computeGroupDeltaTicks', () => {
  it('computes CPU percent from 100ns kernel+user deltas across logical cores', () => {
    assert.equal(computeCpuPercent(300_000_000, 30_000, 8), 12.5)
    assert.equal(computeCpuPercent(10_000_000, 1_000, 1), 100)
    assert.equal(computeCpuPercent(0, 30_000, 8), 0)
    assert.equal(computeCpuPercent(-10, 30_000, 8), 0)
    assert.equal(computeCpuPercent(1000, 0, 8), 0)
  })

  it('tracks per-pid deltas without going negative when a child process exits', () => {
    const prev = buildTicksByPid([
      { ProcessId: 1, KernelModeTime: 100, UserModeTime: 200 },
      { ProcessId: 2, KernelModeTime: 500, UserModeTime: 500 }
    ])
    const currentGroup = [
      { ProcessId: 1, KernelModeTime: 150, UserModeTime: 250 },
      { ProcessId: 3, KernelModeTime: 40, UserModeTime: 60 }
    ]
    assert.equal(computeGroupDeltaTicks(currentGroup, prev), 200)
  })
})

describe('linearRegressionSlope', () => {
  it('computes exact slope and handles degenerate inputs', () => {
    const slope = linearRegressionSlope([
      { x: 10, y: 100 },
      { x: 20, y: 115 },
      { x: 30, y: 130 }
    ])
    assert.equal(slope, 1.5)
    assert.equal(linearRegressionSlope([{ x: 10, y: 100 }]), null)
    assert.equal(linearRegressionSlope([{ x: 10, y: 100 }, { x: 10, y: 120 }]), 0)
  })
})

describe('summarizeSoak and leak detection', () => {
  it('ignores warmup spike and flags leak only when both slope > 1 and rise > 10%', () => {
    const leaky = [
      makeSample(0, { total_ws_mb: 300, app_cpu: 0, core_cpu: 0, webview_cpu: 0, shells_cpu: 0 }),
      makeSample(5, { total_ws_mb: 700, webview_ws_mb: 400 }),
      makeSample(10, { total_ws_mb: 600, webview_ws_mb: 320, js_heap_used_mb: 80 }),
      makeSample(20, { total_ws_mb: 620, webview_ws_mb: 340, js_heap_used_mb: 90 }),
      makeSample(30, { total_ws_mb: 640, webview_ws_mb: 360, js_heap_used_mb: 100 }),
      makeSample(40, { total_ws_mb: 665, webview_ws_mb: 385, js_heap_used_mb: 110 })
    ]
    const resLeaky = summarizeSoak(leaky)
    assert.equal(resLeaky.leak_suspect, true)
    assert.equal(resLeaky.post_warmup_samples, 4)
    assert.ok(resLeaky.slopes_mb_per_min.total > 1)
    assert.ok(resLeaky.total_after_warmup.pct_change > 10)
    assert.equal(resLeaky.memory.total_ws_mb.initial, 300)
    assert.equal(resLeaky.memory.total_ws_mb.final, 665)
    assert.equal(resLeaky.memory.total_ws_mb.max, 700)
    assert.equal(resLeaky.cpu_avg_percent.webview, 5)
  })

  it('does not flag leak when only one threshold is exceeded', () => {
    const highBaseFastSlopeLowPct = [
      makeSample(10, { total_ws_mb: 2000 }),
      makeSample(20, { total_ws_mb: 2020 }),
      makeSample(30, { total_ws_mb: 2040 })
    ]
    assert.equal(summarizeSoak(highBaseFastSlopeLowPct).leak_suspect, false)

    const slowSlopeHighPct = [
      makeSample(10, { total_ws_mb: 100 }),
      makeSample(35, { total_ws_mb: 108 }),
      makeSample(60, { total_ws_mb: 116 })
    ]
    assert.equal(summarizeSoak(slowSlopeHighPct).leak_suspect, false)

    const warmupOnly = [makeSample(0, { total_ws_mb: 100 }), makeSample(5, { total_ws_mb: 500 })]
    const resWarmupOnly = summarizeSoak(warmupOnly)
    assert.equal(resWarmupOnly.leak_suspect, false)
    assert.equal(resWarmupOnly.slopes_mb_per_min.total, null)
  })

  it('formats CSV header and rows with 14 matching columns', () => {
    const headerCols = CSV_HEADER.split(',')
    const rowCols = formatCsvRow(makeSample(12.5)).split(',')
    assert.equal(headerCols.length, 14)
    assert.equal(rowCols.length, 14)
    assert.equal(rowCols[1], '12.50')
    assert.equal(rowCols[12], '1200')
    assert.equal(rowCols[13], '10')
  })
})
