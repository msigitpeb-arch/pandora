const APP_PROCESS_NAMES = new Set(['pandora-app.exe', 'pandora.exe'])
const WEBVIEW_PROCESS_NAME = 'msedgewebview2.exe'
const SHELL_PROCESS_NAMES = new Set([
  'powershell.exe',
  'pwsh.exe',
  'cmd.exe',
  'conhost.exe',
  'openconsole.exe'
])

export const CSV_HEADER = [
  'ts',
  'elapsed_min',
  'app_ws_mb',
  'core_ws_mb',
  'webview_ws_mb',
  'shells_ws_mb',
  'total_ws_mb',
  'app_cpu',
  'core_cpu',
  'webview_cpu',
  'shells_cpu',
  'js_heap_used_mb',
  'dom_nodes',
  'panes_running'
].join(',')

const MEMORY_KEYS = [
  'app_ws_mb',
  'core_ws_mb',
  'webview_ws_mb',
  'shells_ws_mb',
  'total_ws_mb',
  'js_heap_used_mb'
]

function toNum(value) {
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}

export function round2(value) {
  return Math.round(toNum(value) * 100) / 100
}

function normName(proc) {
  return String(proc?.Name ?? '').trim().toLowerCase()
}

export function collectDescendants(processes, rootPid) {
  if (typeof rootPid !== 'number' || !Number.isFinite(rootPid) || rootPid <= 0) return []
  const byParent = new Map()
  for (const proc of processes) {
    const ppid = toNum(proc?.ParentProcessId)
    let list = byParent.get(ppid)
    if (!list) {
      list = []
      byParent.set(ppid, list)
    }
    list.push(proc)
  }

  const visited = new Set([rootPid])
  const queue = [rootPid]
  const out = []
  while (queue.length > 0) {
    const pid = queue.shift()
    const children = byParent.get(pid) ?? []
    for (const child of children) {
      const childPid = toNum(child?.ProcessId)
      if (childPid <= 0 || visited.has(childPid)) continue
      visited.add(childPid)
      out.push(child)
      queue.push(childPid)
    }
  }
  return out
}

function isAncestor(byPid, candidatePid, targetPid) {
  if (!candidatePid || !targetPid) return false
  const visited = new Set()
  let current = byPid.get(targetPid)
  while (current) {
    const pid = toNum(current.ProcessId)
    if (visited.has(pid)) return false
    visited.add(pid)
    const ppid = toNum(current.ParentProcessId)
    if (ppid === candidatePid) return true
    current = byPid.get(ppid)
  }
  return false
}

function pickAppProcess(processes, byPid, corePid) {
  const candidates = processes.filter((p) => APP_PROCESS_NAMES.has(normName(p)))
  if (candidates.length <= 1) return candidates[0] ?? null
  return candidates.find((p) => isAncestor(byPid, toNum(p.ProcessId), corePid)) ?? candidates[0]
}

export function classifyProcesses(processes, corePid) {
  const list = Array.isArray(processes) ? processes : []
  const byPid = new Map(list.map((p) => [toNum(p?.ProcessId), p]))
  const coreProc = typeof corePid === 'number' && corePid > 0 ? byPid.get(corePid) ?? null : null
  const appProc = pickAppProcess(list, byPid, corePid)
  const appPid = appProc ? toNum(appProc.ProcessId) : null

  const webview = appPid
    ? collectDescendants(list, appPid).filter((p) => normName(p) === WEBVIEW_PROCESS_NAME)
    : []
  const shells =
    typeof corePid === 'number' && corePid > 0
      ? collectDescendants(list, corePid).filter((p) => SHELL_PROCESS_NAMES.has(normName(p)))
      : []

  return {
    appPid,
    corePid: coreProc ? corePid : null,
    groups: {
      app: appProc ? [appProc] : [],
      core: coreProc ? [coreProc] : [],
      webview,
      shells
    }
  }
}

export function sumWorkingSetMb(procs) {
  let bytes = 0
  for (const proc of procs) {
    bytes += toNum(proc?.WorkingSetSize)
  }
  return bytes / (1024 * 1024)
}

export function processTicks(proc) {
  return toNum(proc?.KernelModeTime) + toNum(proc?.UserModeTime)
}

export function buildTicksByPid(processes) {
  const map = new Map()
  for (const proc of processes) {
    const pid = toNum(proc?.ProcessId)
    if (pid > 0) map.set(pid, processTicks(proc))
  }
  return map
}

export function computeGroupDeltaTicks(procs, prevTicksByPid) {
  if (!prevTicksByPid) return 0
  let total = 0
  for (const proc of procs) {
    const pid = toNum(proc?.ProcessId)
    const curr = processTicks(proc)
    const prev = prevTicksByPid.get(pid)
    total += prev !== undefined ? Math.max(0, curr - prev) : Math.max(0, curr)
  }
  return total
}

export function computeCpuPercent(deltaTicks, deltaWallMs, logicalCores) {
  if (deltaTicks <= 0 || deltaWallMs <= 0 || logicalCores <= 0) return 0
  return deltaTicks / (deltaWallMs * 100 * logicalCores)
}

export function linearRegressionSlope(points) {
  if (!Array.isArray(points) || points.length < 2) return null
  let sumX = 0
  let sumY = 0
  for (const pt of points) {
    sumX += toNum(pt.x)
    sumY += toNum(pt.y)
  }
  const meanX = sumX / points.length
  const meanY = sumY / points.length
  let num = 0
  let den = 0
  for (const pt of points) {
    const dx = toNum(pt.x) - meanX
    num += dx * (toNum(pt.y) - meanY)
    den += dx * dx
  }
  return den === 0 ? 0 : num / den
}

export function summarizeMemorySeries(values) {
  if (!Array.isArray(values) || values.length === 0) return null
  let max = -Infinity
  for (const v of values) {
    if (v > max) max = v
  }
  return {
    initial: round2(values[0]),
    final: round2(values[values.length - 1]),
    max: round2(max)
  }
}

function average(values) {
  if (!Array.isArray(values) || values.length === 0) return 0
  let sum = 0
  for (const v of values) sum += toNum(v)
  return round2(sum / values.length)
}

function computeTotalAfterWarmup(postWarmup) {
  if (postWarmup.length === 0) return null
  const initial = toNum(postWarmup[0].total_ws_mb)
  const final = toNum(postWarmup[postWarmup.length - 1].total_ws_mb)
  const pctChange = initial > 0 ? (final - initial) / initial : null
  return {
    initial: round2(initial),
    final: round2(final),
    pct_change: pctChange === null ? null : round2(pctChange * 100)
  }
}

function computeSlopes(postWarmup) {
  const series = (key) => postWarmup.map((s) => ({ x: s.elapsed_min, y: s[key] }))
  const roundSlope = (val) => (val === null ? null : Math.round(val * 10000) / 10000)
  return {
    webview: roundSlope(linearRegressionSlope(series('webview_ws_mb'))),
    core: roundSlope(linearRegressionSlope(series('core_ws_mb'))),
    total: roundSlope(linearRegressionSlope(series('total_ws_mb'))),
    js_heap: roundSlope(linearRegressionSlope(series('js_heap_used_mb')))
  }
}

export function summarizeSoak(samples, opts = {}) {
  const warmupMinutes = opts.warmupMinutes ?? 10
  const list = Array.isArray(samples) ? samples : []
  const memory = {}
  for (const key of MEMORY_KEYS) {
    memory[key] = summarizeMemorySeries(list.map((s) => toNum(s[key])))
  }

  const postWarmup = list.filter((s) => toNum(s.elapsed_min) >= warmupMinutes)
  const slopes = computeSlopes(postWarmup)
  const afterWarmup = computeTotalAfterWarmup(postWarmup)
  const cpuSamples = list.filter((s, idx) => (s.hasCpuDelta !== undefined ? s.hasCpuDelta : idx > 0))
  const leakSuspect = Boolean(
    slopes.total !== null &&
      slopes.total > 1 &&
      afterWarmup?.pct_change !== null &&
      afterWarmup?.pct_change !== undefined &&
      afterWarmup.pct_change > 10
  )

  return {
    sample_count: list.length,
    warmup_minutes: warmupMinutes,
    post_warmup_samples: postWarmup.length,
    memory,
    slopes_mb_per_min: slopes,
    total_after_warmup: afterWarmup,
    cpu_avg_percent: {
      app: average(cpuSamples.map((s) => s.app_cpu)),
      core: average(cpuSamples.map((s) => s.core_cpu)),
      webview: average(cpuSamples.map((s) => s.webview_cpu)),
      shells: average(cpuSamples.map((s) => s.shells_cpu))
    },
    leak_suspect: leakSuspect,
    dead_panes: opts.deadPanes ?? [],
    meta: opts.meta ?? {}
  }
}

export function formatCsvRow(sample) {
  return [
    sample.ts,
    round2(sample.elapsed_min).toFixed(2),
    round2(sample.app_ws_mb).toFixed(2),
    round2(sample.core_ws_mb).toFixed(2),
    round2(sample.webview_ws_mb).toFixed(2),
    round2(sample.shells_ws_mb).toFixed(2),
    round2(sample.total_ws_mb).toFixed(2),
    round2(sample.app_cpu).toFixed(2),
    round2(sample.core_cpu).toFixed(2),
    round2(sample.webview_cpu).toFixed(2),
    round2(sample.shells_cpu).toFixed(2),
    round2(sample.js_heap_used_mb).toFixed(2),
    Math.round(toNum(sample.dom_nodes)),
    Math.round(toNum(sample.panes_running))
  ].join(',')
}
