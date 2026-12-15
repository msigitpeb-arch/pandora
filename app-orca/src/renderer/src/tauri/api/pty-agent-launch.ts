import type { PtyApi } from '../../../../preload/api/terminal/pty-api'
import { coreCall, isTauriRuntime } from '../core/core-client'
import { bindPanePtyId } from './pty-window-tab-registry'
import { toCoreAgentId } from './tauri-agent-catalog'

export type PtySpawnOptions = Parameters<PtyApi['spawn']>[0]
export type PtySpawnResult = Awaited<ReturnType<PtyApi['spawn']>>

export interface LaunchAgentHooks {
  onSpawned?: (id: string) => void
}

function readTrimmedOption(
  source: Readonly<Record<string, string>> | undefined,
  key: string
): string | undefined {
  const raw = source?.[key]
  if (typeof raw !== 'string') return undefined
  const trimmed = raw.trim()
  return trimmed.length > 0 ? trimmed : undefined
}

function extractModelAndEffort(opts: PtySpawnOptions): { model?: string; effort?: string } {
  const launch = opts.agentLaunch?.launch
  const model =
    readTrimmedOption(launch?.sessionOptions, 'model') ??
    readTrimmedOption(launch?.chatOptions, 'model')
  const effort =
    readTrimmedOption(launch?.sessionOptions, 'effort') ??
    readTrimmedOption(launch?.chatOptions, 'effort')
  return {
    ...(model ? { model } : {}),
    ...(effort ? { effort } : {})
  }
}

export async function launchAgentPane(
  opts: PtySpawnOptions,
  hooks?: LaunchAgentHooks
): Promise<PtySpawnResult> {
  if (!isTauriRuntime()) {
    throw new Error('Agent PTY tidak tersedia di luar Tauri')
  }
  const coreAgent = opts.launchAgent ? toCoreAgentId(opts.launchAgent) : null
  if (!coreAgent) {
    throw new Error(`Agent "${opts.launchAgent ?? 'unknown'}" tidak didukung oleh core Pandora`)
  }
  const { model, effort } = extractModelAndEffort(opts)
  // Ignore renderer command, startupCommandDelivery, trustWorktreeId, and env so bypass flags never reach core.
  const started = await coreCall<{ pane_id: number }>('agent.start', {
    agent: coreAgent,
    ...(opts.cwd ? { cwd: opts.cwd } : {}),
    ...(model ? { model } : {}),
    ...(effort ? { effort } : {}),
    cols: opts.cols,
    rows: opts.rows
  })
  const id = String(started.pane_id)
  if (opts.tabId && opts.leafId) {
    bindPanePtyId(`${opts.tabId}:${opts.leafId}`, id)
  }
  await coreCall<{ scrollback: string }>('pane.attach', { id: started.pane_id })
  hooks?.onSpawned?.(id)
  return { id, launchAgent: opts.launchAgent }
}
