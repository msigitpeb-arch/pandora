import { projectAgentLaunchSettings } from '../../../../shared/agent-launch/choices/agent-launch-settings'
import type { GlobalSettings } from '../../../../shared/settings/global-settings-types'
import { coreCall, isTauriRuntime } from '../core/core-client'
import { detectHostPlatform } from '../host-platform'
import { toCoreAgentId, type CoreAgentId } from './tauri-agent-catalog'

const CORE_ORCA_AGENTS = ['antigravity', 'claude', 'codex', 'gemini', 'opencode'] as const

const LAUNCH_SYNC_KEYS: ReadonlyArray<keyof GlobalSettings> = [
  'agentPermissionDefault',
  'agentPermissionOverrides',
  'agentDefaultArgs',
  'agentDefaultEnv',
  'agentLaunchChoices'
]

/** Tokenize a raw CLI arguments string into argv entries for core agent.args.<id>. */
export function tokenizeAgentArgs(raw: string | undefined): string[] {
  if (!raw || !raw.trim()) return []
  const tokens: string[] = []
  let current = ''
  let quote: '"' | "'" | null = null
  let hasToken = false

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i]
    if (quote) {
      if (ch === '\\' && quote === '"' && i + 1 < raw.length) {
        current += raw[++i]
      } else if (ch === quote) {
        quote = null
      } else {
        current += ch
      }
      hasToken = true
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      hasToken = true
    } else if (ch === '\\' && i + 1 < raw.length) {
      current += raw[++i]
      hasToken = true
    } else if (/\s/.test(ch)) {
      if (hasToken) {
        tokens.push(current)
        current = ''
        hasToken = false
      }
    } else {
      current += ch
      hasToken = true
    }
  }
  if (hasToken) tokens.push(current)
  return tokens
}

function isAgentFullAccess(orcaId: string, settings: GlobalSettings): boolean {
  const override = settings.agentPermissionOverrides?.[orcaId]
  const effective =
    override && override !== 'default' ? override : settings.agentPermissionDefault
  return effective === 'full-access'
}

function normalizeAgentEnv(env: Record<string, string> | undefined): Record<string, string> {
  if (!env) return {}
  const next: Record<string, string> = {}
  for (const [k, v] of Object.entries(env)) {
    const key = k.trim()
    if (key && typeof v === 'string') {
      next[key] = v
    }
  }
  return next
}

function sameJsonValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

function shouldSyncLaunchSettings(updates: Partial<GlobalSettings>): boolean {
  return LAUNCH_SYNC_KEYS.some((key) => key in updates)
}

async function syncSingleAgent(
  orcaId: string,
  coreId: CoreAgentId,
  current: GlobalSettings,
  next: GlobalSettings,
  currentUserArgs: Partial<Record<string, string>>,
  nextUserArgs: Partial<Record<string, string>>,
  forceAll: boolean
): Promise<void> {
  const nextBypass = isAgentFullAccess(orcaId, next)
  const prevBypass = isAgentFullAccess(orcaId, current)
  if (forceAll || nextBypass !== prevBypass) {
    await coreCall('setting.set', { key: `agent.bypass.${coreId}`, value: nextBypass })
  }

  const nextArgs = tokenizeAgentArgs(nextUserArgs[orcaId])
  const prevArgs = tokenizeAgentArgs(currentUserArgs[orcaId])
  if (forceAll || !sameJsonValue(nextArgs, prevArgs)) {
    await coreCall('setting.set', { key: `agent.args.${coreId}`, value: nextArgs })
  }

  const nextEnv = normalizeAgentEnv(next.agentDefaultEnv?.[orcaId])
  const prevEnv = normalizeAgentEnv(current.agentDefaultEnv?.[orcaId])
  if (forceAll || !sameJsonValue(nextEnv, prevEnv)) {
    await coreCall('setting.set', { key: `agent.env.${coreId}`, value: nextEnv })
  }
}

/** Sync per-agent bypass, args, and env overrides to core KV settings. */
export async function syncCoreAgentSettings(
  current: GlobalSettings,
  next: GlobalSettings,
  updates: Partial<GlobalSettings>,
  forceAll = false
): Promise<void> {
  if (!isTauriRuntime()) return
  if (!forceAll && !shouldSyncLaunchSettings(updates)) return

  const platform = detectHostPlatform()
  const currentUserArgs =
    projectAgentLaunchSettings(current, platform).agentPermission?.userArgs ??
    current.agentDefaultArgs ??
    {}
  const nextUserArgs =
    projectAgentLaunchSettings(next, platform).agentPermission?.userArgs ??
    next.agentDefaultArgs ??
    {}
  const tasks: Array<Promise<void>> = []
  for (const orcaId of CORE_ORCA_AGENTS) {
    const coreId = toCoreAgentId(orcaId)
    if (!coreId) continue
    tasks.push(
      syncSingleAgent(orcaId, coreId, current, next, currentUserArgs, nextUserArgs, forceAll)
    )
  }
  await Promise.all(tasks)
}
