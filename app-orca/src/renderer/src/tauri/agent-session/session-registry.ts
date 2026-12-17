import type { StructuredAgentSessionTargetSelection } from '../../../../shared/agent-session/requests/structured-agent-session-send-mutation'
import { coreCall, isTauriRuntime } from '../core/core-client'
import type { CoreProject } from '../api/repos-api'
import { toOrcaAgentId } from '../api/tauri-agent-catalog'
import { buildWorktreeId, isRootOrch, parseWorktreeId } from '../api/worktree-orch-id'
import { type CoreOrch, normalizePath } from '../api/worktrees-mapping'
import type { CoreSessionItem, CoreSessionPermissionOption } from './core-types'

const SESSION_ID_RE = /^[A-Za-z0-9-]{1,64}$/
const ALIAS_SETTING_PREFIX = 'agent_session.alias.'
const ORCH_ALIAS_SETTING_PREFIX = 'agent_session.orch_alias.'

export function isValidSessionId(sessionId: string): boolean {
  return SESSION_ID_RE.test(sessionId)
}

function aliasSettingKey(sessionId: string): string {
  return `${ALIAS_SETTING_PREFIX}${sessionId}`
}

function orchAliasSettingKey(orchId: number): string {
  return `${ORCH_ALIAS_SETTING_PREFIX}${orchId}`
}

export type CoreSessionMeta = {
  workspaceId: string
  agent: string
  model?: string
  effort?: string
}

export type CorePermissionMeta = {
  requestId: string
  options: CoreSessionPermissionOption[]
  status: Extract<CoreSessionItem, { kind: 'permission' }>['status']
  chosen: string | null
}

const sessionToOrchId = new Map<string, number>()
const orchToAliasSessionId = new Map<number, string>()
const sessionMetaByOrch = new Map<number, CoreSessionMeta>()
const revisionsByOrch = new Map<number, Map<string, number>>()
const permissionsByOrch = new Map<number, Map<string, CorePermissionMeta>>()
const maxSeqByOrch = new Map<number, number>()
const targetSelectionByOrch = new Map<number, StructuredAgentSessionTargetSelection>()

function cleanPath(p: string): string {
  return normalizePath(p.replace(/^\\\\\?\\/, ''))
}

export function stripWorktreeSelectorPrefix(selector: string): string {
  const trimmed = selector.trim()
  return trimmed.startsWith('id:') ? trimmed.slice(3) : trimmed
}

export async function resolveOrchByWorktree(worktreeSelector: string): Promise<CoreOrch | null> {
  if (!isTauriRuntime()) return null
  const { repoId, path, orchId } = parseWorktreeId(stripWorktreeSelectorPrefix(worktreeSelector))
  const projectId = Number(repoId)
  if (!repoId || !Number.isInteger(projectId) || projectId <= 0 || !path) {
    return null
  }
  const orches = await coreCall<CoreOrch[]>('orch.list', { project_id: projectId })
  if (!Array.isArray(orches)) return null
  const roots = orches.filter(isRootOrch)
  if (orchId !== undefined) {
    return roots.find((orch) => orch.id === orchId) ?? null
  }
  const target = cleanPath(path)
  const matching = roots.filter(
    (orch) => typeof orch.worktree_path === 'string' && cleanPath(orch.worktree_path) === target
  )
  if (matching.length === 0) return null
  matching.sort((a, b) => a.id - b.id)
  return matching[0]
}

export function registerSession(
  orchId: number,
  aliasSessionId?: string,
  meta?: Partial<CoreSessionMeta>
): void {
  sessionToOrchId.set(String(orchId), orchId)
  if (aliasSessionId && isValidSessionId(aliasSessionId)) {
    sessionToOrchId.set(aliasSessionId, orchId)
    if (parseNumericOrchId(aliasSessionId) === null) {
      orchToAliasSessionId.set(orchId, aliasSessionId)
    }
  }
  if (meta) {
    const prev = sessionMetaByOrch.get(orchId)
    sessionMetaByOrch.set(orchId, {
      workspaceId: meta.workspaceId ?? prev?.workspaceId ?? '',
      agent: meta.agent ?? prev?.agent ?? 'antigravity'
    })
  }
}

/** Persist forward and reverse sessionId aliases to core KV settings. */
export async function persistSessionAlias(sessionId: string, orchId: number): Promise<void> {
  if (!isValidSessionId(sessionId)) {
    throw new Error('Invalid sessionId.')
  }
  await coreCall('setting.set', { key: aliasSettingKey(sessionId), value: orchId })
  await coreCall('setting.set', { key: orchAliasSettingKey(orchId), value: sessionId })
}

export function getCachedAliasSessionId(orchId: number): string | undefined {
  return orchToAliasSessionId.get(orchId)
}

export function hasSessionMeta(orchId: number): boolean {
  return sessionMetaByOrch.has(orchId)
}

export function getSessionMeta(orchId: number): CoreSessionMeta | undefined {
  return sessionMetaByOrch.get(orchId)
}

export function updateSessionMeta(orchId: number, patch: Partial<CoreSessionMeta>): void {
  const prev = sessionMetaByOrch.get(orchId)
  sessionMetaByOrch.set(orchId, {
    workspaceId: patch.workspaceId ?? prev?.workspaceId ?? '',
    agent: patch.agent ?? prev?.agent ?? 'antigravity',
    ...('model' in patch ? { model: patch.model } : prev?.model ? { model: prev.model } : {}),
    ...('effort' in patch ? { effort: patch.effort } : prev?.effort ? { effort: prev.effort } : {})
  })
}

export function setTargetSelection(
  orchId: number,
  selection: StructuredAgentSessionTargetSelection | null
): void {
  if (selection) {
    targetSelectionByOrch.set(orchId, selection)
  } else {
    targetSelectionByOrch.delete(orchId)
  }
}

export function getTargetSelection(
  orchId: number
): StructuredAgentSessionTargetSelection | undefined {
  return targetSelectionByOrch.get(orchId)
}

function parseNumericOrchId(sessionId: string): number | null {
  if (!/^\d+$/.test(sessionId)) return null
  const parsed = Number(sessionId)
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null
}

async function readAliasOrchId(sessionId: string): Promise<number | null> {
  try {
    const res = await coreCall<{ value?: unknown }>('setting.get', {
      key: aliasSettingKey(sessionId)
    })
    const value = res?.value
    return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null
  } catch {
    return null
  }
}

export async function readPersistedOrchAlias(orchId: number): Promise<string | null> {
  try {
    const res = await coreCall<{ value?: unknown }>('setting.get', {
      key: orchAliasSettingKey(orchId)
    })
    const value = res?.value
    if (
      typeof value === 'string' &&
      isValidSessionId(value) &&
      parseNumericOrchId(value) === null
    ) {
      orchToAliasSessionId.set(orchId, value)
      sessionToOrchId.set(value, orchId)
      return value
    }
    return null
  } catch {
    return null
  }
}

export async function resolveAliasSessionId(orchId: number): Promise<string> {
  return (
    orchToAliasSessionId.get(orchId) ?? (await readPersistedOrchAlias(orchId)) ?? String(orchId)
  )
}

export async function listChatOrches(): Promise<CoreOrch[]> {
  if (!isTauriRuntime()) return []
  try {
    const projects = await coreCall<CoreProject[]>('project.list', {})
    if (!Array.isArray(projects) || projects.length === 0) return []
    const lists = await Promise.all(
      projects
        .filter((p) => typeof p?.id === 'number' && Number.isSafeInteger(p.id) && p.id > 0)
        .map((p) => coreCall<CoreOrch[]>('orch.list', { project_id: p.id }).catch(() => []))
    )
    return lists
      .flat()
      .filter((orch): orch is CoreOrch => Boolean(orch && orch.open_in === 'chat'))
  } catch {
    return []
  }
}

async function findChatOrchById(orchId: number): Promise<CoreOrch | null> {
  const orches = await listChatOrches()
  return orches.find((orch) => orch.id === orchId) ?? null
}

export function buildOrchMeta(orch: CoreOrch): Partial<CoreSessionMeta> | undefined {
  const orcaAgent = orch.agent ? (toOrcaAgentId(orch.agent) ?? orch.agent) : undefined
  const workspaceId =
    typeof orch.project_id === 'number' &&
    typeof orch.worktree_path === 'string' &&
    orch.worktree_path.length > 0
      ? buildWorktreeId(String(orch.project_id), orch.worktree_path)
      : undefined
  if (!workspaceId && !orcaAgent) return undefined
  return {
    ...(workspaceId ? { workspaceId } : {}),
    ...(orcaAgent ? { agent: orcaAgent } : {})
  }
}

export function unbindSession(sessionId: string): void {
  const orchId = sessionToOrchId.get(sessionId) ?? parseNumericOrchId(sessionId)
  if (orchId !== null) {
    sessionMetaByOrch.delete(orchId)
  }
}

/** Resolve a sessionId via memory cache, numeric orchId, or persisted alias, verifying chat ownership. */
export async function resolveOrchId(sessionId: string): Promise<number | null> {
  if (!isValidSessionId(sessionId)) return null
  const mapped = sessionToOrchId.get(sessionId)
  if (mapped !== undefined) return mapped
  const candidate = parseNumericOrchId(sessionId) ?? (await readAliasOrchId(sessionId))
  if (candidate === null) return null
  const orch = await findChatOrchById(candidate)
  if (!orch) return null
  registerSession(orch.id, sessionId, buildOrchMeta(orch))
  return orch.id
}

function getOrCreateRevisionMap(orchId: number): Map<string, number> {
  let map = revisionsByOrch.get(orchId)
  if (!map) {
    map = new Map()
    revisionsByOrch.set(orchId, map)
  }
  return map
}

export function ensureItemRevision(orchId: number, itemId: string): number {
  const map = getOrCreateRevisionMap(orchId)
  const existing = map.get(itemId)
  if (existing !== undefined) return existing
  map.set(itemId, 1)
  return 1
}

export function nextItemRevision(orchId: number, itemId: string): number {
  const map = getOrCreateRevisionMap(orchId)
  const next = (map.get(itemId) ?? 0) + 1
  map.set(itemId, next)
  return next
}

export function noteOrchSequence(orchId: number, seq: number): number {
  const next = Math.max(maxSeqByOrch.get(orchId) ?? 0, seq)
  maxSeqByOrch.set(orchId, next)
  return next
}

export function getOrchSequence(orchId: number): number {
  return maxSeqByOrch.get(orchId) ?? 0
}

export function recordPermissionItem(
  orchId: number,
  item: Extract<CoreSessionItem, { kind: 'permission' }>
): void {
  let map = permissionsByOrch.get(orchId)
  if (!map) {
    map = new Map()
    permissionsByOrch.set(orchId, map)
  }
  map.set(item.item_id, {
    requestId: item.request_id,
    options: item.options,
    status: item.status,
    chosen: item.chosen ?? null
  })
}

export function getPermissionItem(orchId: number, itemId: string): CorePermissionMeta | null {
  return permissionsByOrch.get(orchId)?.get(itemId) ?? null
}

export function markPermissionResolved(orchId: number, itemId: string, optionId: string): void {
  const existing = permissionsByOrch.get(orchId)?.get(itemId)
  if (existing) {
    const kind = existing.options.find((opt) => opt.id === optionId)?.kind
    existing.status = kind === 'reject_once' || kind === 'reject_always' ? 'denied' : 'allowed'
    existing.chosen = optionId
  }
}

export function resetAgentSessionRegistryForTests(): void {
  sessionToOrchId.clear()
  orchToAliasSessionId.clear()
  sessionMetaByOrch.clear()
  revisionsByOrch.clear()
  permissionsByOrch.clear()
  maxSeqByOrch.clear()
  targetSelectionByOrch.clear()
}
