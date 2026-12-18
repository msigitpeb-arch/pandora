import type { PtyApi } from '../../../../preload/api/terminal/pty-api'
import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import { isTuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent-config'
import { agentKindToTuiAgent } from '../../../../shared/agent-status/identity/agent-kind'
import { recognizeAgentProcessFromCommandLine } from '../../../../shared/agent-status/process/agent-process-recognition'
import { coreCall, isTauriRuntime } from '../core/core-client'
import { bindPanePtyId } from './pty-window-tab-registry'
import { toCoreAgentId } from './tauri-agent-catalog'

export type PtySpawnOptions = Parameters<PtyApi['spawn']>[0]
export type PtySpawnResult = Awaited<ReturnType<PtyApi['spawn']>>

export interface AgentLaunchExtractedOptions {
  model?: string
  effort?: string
}

export interface LaunchAgentHooks {
  onSpawned?: (id: string, options: AgentLaunchExtractedOptions) => void
}

function isCoreSupportedTuiAgent(agent: TuiAgent | null | undefined): agent is TuiAgent {
  return Boolean(agent && toCoreAgentId(agent) !== null)
}

export function resolveSpawnLaunchAgent(opts: PtySpawnOptions): TuiAgent | undefined {
  if (opts.launchAgent) {
    return opts.launchAgent
  }
  const agentLaunchAgent = opts.agentLaunch?.launch?.agent
  if (isCoreSupportedTuiAgent(agentLaunchAgent)) {
    return agentLaunchAgent
  }
  const telemetryAgent = agentKindToTuiAgent(opts.telemetry?.agent_kind)
  if (isCoreSupportedTuiAgent(telemetryAgent)) {
    return telemetryAgent
  }
  const command = opts.launchConfig?.agentCommand?.trim() || opts.command
  const recognized = recognizeAgentProcessFromCommandLine(command)
  if (recognized && isTuiAgent(recognized.agent) && isCoreSupportedTuiAgent(recognized.agent)) {
    return recognized.agent
  }
  return undefined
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

export function extractAgentLaunchOptions(opts: PtySpawnOptions): AgentLaunchExtractedOptions {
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
    throw new Error('Agent terminals are only available in the Pandora app.')
  }
  const coreAgent = opts.launchAgent ? toCoreAgentId(opts.launchAgent) : null
  if (!coreAgent) {
    throw new Error(`Agent "${opts.launchAgent ?? 'unknown'}" is not supported by Pandora yet.`)
  }
  const extracted = extractAgentLaunchOptions(opts)
  // Ignore renderer command, startupCommandDelivery, trustWorktreeId, and env so bypass flags never reach core.
  const started = await coreCall<{ pane_id: number }>('agent.start', {
    agent: coreAgent,
    ...(opts.cwd ? { cwd: opts.cwd } : {}),
    ...(extracted.model ? { model: extracted.model } : {}),
    ...(extracted.effort ? { effort: extracted.effort } : {}),
    cols: opts.cols,
    rows: opts.rows
  })
  const id = String(started.pane_id)
  if (opts.tabId && opts.leafId) {
    bindPanePtyId(`${opts.tabId}:${opts.leafId}`, id)
  }
  await coreCall<{ scrollback: string }>('pane.attach', { id: started.pane_id })
  hooks?.onSpawned?.(id, extracted)
  return { id, launchAgent: opts.launchAgent }
}
