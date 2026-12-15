import { execFile } from 'node:child_process'
import os from 'node:os'
import { promisify } from 'node:util'
import { coreCallInPage } from './live-flow-terminal.mjs'
import {
  buildTicksByPid,
  classifyProcesses,
  computeCpuPercent,
  computeGroupDeltaTicks,
  round2,
  sumWorkingSetMb
} from './perf-summary.mjs'

const execFileAsync = promisify(execFile)
const MB = 1024 * 1024
const PS_PROCESS_QUERY =
  'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,WorkingSetSize,KernelModeTime,UserModeTime | ConvertTo-Json -Compress'

export async function readWindowsProcesses() {
  const { stdout } = await execFileAsync(
    'powershell',
    ['-NoProfile', '-Command', PS_PROCESS_QUERY],
    { maxBuffer: 16 * 1024 * 1024, windowsHide: true }
  )
  const trimmed = stdout.trim()
  if (!trimmed) return []
  const parsed = JSON.parse(trimmed)
  return Array.isArray(parsed) ? parsed : [parsed]
}

export async function readRendererMetrics(page, cdpSession) {
  if (cdpSession) {
    try {
      const { metrics } = await cdpSession.send('Performance.getMetrics')
      const byName = new Map((metrics ?? []).map((m) => [m.name, m.value]))
      if (byName.has('JSHeapUsedSize')) {
        return {
          jsHeapUsedMb: byName.get('JSHeapUsedSize') / MB,
          jsHeapTotalMb: (byName.get('JSHeapTotalSize') ?? 0) / MB,
          domNodes: Math.round(byName.get('Nodes') ?? 0),
          documents: Math.round(byName.get('Documents') ?? 0),
          source: 'cdp'
        }
      }
    } catch {
      // Fall back to performance.memory when CDP metrics are unavailable.
    }
  }

  const fallback = await page.evaluate(() => ({
    used: performance.memory?.usedJSHeapSize ?? 0,
    total: performance.memory?.totalJSHeapSize ?? 0,
    nodes: document.getElementsByTagName('*').length,
    docs: 1
  }))
  return {
    jsHeapUsedMb: fallback.used / MB,
    jsHeapTotalMb: fallback.total / MB,
    domNodes: fallback.nodes,
    documents: fallback.docs,
    source: 'performance.memory'
  }
}

function recordDeadPanes(panes, trackedIds, seenDeadIds, elapsedMin, events) {
  const byId = new Map((panes ?? []).map((p) => [p.id, p]))
  for (const id of trackedIds) {
    const pane = byId.get(id)
    if (pane?.status === 'running') continue
    if (seenDeadIds.has(id)) continue
    seenDeadIds.add(id)
    const status = pane ? JSON.stringify(pane.status) : 'missing'
    console.warn(`[perf-soak] pane ${id} stopped running at ${round2(elapsedMin)}m (${status})`)
    events.push({ pane_id: id, elapsed_min: round2(elapsedMin), status })
  }
}

function computeGroupCpu(groups, prevTicksByPid, deltaWallMs, logicalCores) {
  if (!prevTicksByPid || deltaWallMs <= 0) {
    return { app: 0, core: 0, webview: 0, shells: 0, hasCpuDelta: false }
  }
  return {
    app: computeCpuPercent(computeGroupDeltaTicks(groups.app, prevTicksByPid), deltaWallMs, logicalCores),
    core: computeCpuPercent(computeGroupDeltaTicks(groups.core, prevTicksByPid), deltaWallMs, logicalCores),
    webview: computeCpuPercent(
      computeGroupDeltaTicks(groups.webview, prevTicksByPid),
      deltaWallMs,
      logicalCores
    ),
    shells: computeCpuPercent(
      computeGroupDeltaTicks(groups.shells, prevTicksByPid),
      deltaWallMs,
      logicalCores
    ),
    hasCpuDelta: true
  }
}

function buildSample({ nowMs, startMs, groups, cpu, renderer, panesRunning }) {
  const appWs = sumWorkingSetMb(groups.app)
  const coreWs = sumWorkingSetMb(groups.core)
  const webviewWs = sumWorkingSetMb(groups.webview)
  const shellsWs = sumWorkingSetMb(groups.shells)
  return {
    ts: new Date(nowMs).toISOString(),
    elapsed_min: (nowMs - startMs) / 60_000,
    app_ws_mb: appWs,
    core_ws_mb: coreWs,
    webview_ws_mb: webviewWs,
    shells_ws_mb: shellsWs,
    total_ws_mb: appWs + coreWs + webviewWs + shellsWs,
    app_cpu: cpu.app,
    core_cpu: cpu.core,
    webview_cpu: cpu.webview,
    shells_cpu: cpu.shells,
    js_heap_used_mb: renderer.jsHeapUsedMb,
    js_heap_total_mb: renderer.jsHeapTotalMb,
    dom_nodes: renderer.domNodes,
    documents: renderer.documents,
    panes_running: panesRunning,
    hasCpuDelta: cpu.hasCpuDelta
  }
}

export function createSampler(page, cdpSession, trackedPaneIds) {
  const startMs = Date.now()
  const logicalCores = os.cpus().length || 1
  const seenDeadIds = new Set()
  const deadPaneEvents = []
  let prevTicksByPid = null
  let prevSampleMs = null

  async function takeSample() {
    const nowMs = Date.now()
    const [status, panes, processes, renderer] = await Promise.all([
      coreCallInPage(page, 'status', {}),
      coreCallInPage(page, 'pane.list', {}),
      readWindowsProcesses(),
      readRendererMetrics(page, cdpSession)
    ])

    const elapsedMin = (nowMs - startMs) / 60_000
    const { groups } = classifyProcesses(processes, status?.pid)
    const deltaWallMs = prevSampleMs !== null ? nowMs - prevSampleMs : 0
    const cpu = computeGroupCpu(groups, prevTicksByPid, deltaWallMs, logicalCores)
    prevTicksByPid = buildTicksByPid(processes)
    prevSampleMs = nowMs

    const paneList = Array.isArray(panes) ? panes : []
    recordDeadPanes(paneList, trackedPaneIds, seenDeadIds, elapsedMin, deadPaneEvents)
    const panesRunning = paneList.filter((p) => p?.status === 'running').length
    const sample = buildSample({ nowMs, startMs, groups, cpu, renderer, panesRunning })
    return { sample, deadPaneEvents: [...deadPaneEvents] }
  }

  return { takeSample, getDeadPaneEvents: () => [...deadPaneEvents] }
}
