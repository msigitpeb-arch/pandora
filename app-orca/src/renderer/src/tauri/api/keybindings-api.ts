import { inactiveFloatingWorkspaceActionIds } from '../../../../shared/settings/floating-workspace-cohort'
import type { KeybindingsApi } from '../../../../preload/api/preferences/settings-api'
import { isKeybindingActionId } from '../../../../shared/keybindings/definitions'
import { findKeybindingConflicts, formatKeybindingList } from '../../../../shared/keybindings/formatting'
import { normalizeKeybindingArrayForAction } from '../../../../shared/keybindings/normalization'
import {
  getKeybindingResetBindings,
  resolveKeybindingOverrides
} from '../../../../shared/keybindings/profile-defaults'
import type {
  KeybindingActionId,
  KeybindingFileDiagnostic,
  KeybindingFileSnapshot,
  KeybindingOverrides,
  KeybindingPlatform
} from '../../../../shared/keybindings/types'
import {
  isJsonObject,
  normalizeStoredWebOverrides,
  normalizeWebPlatformOverrides,
  removeConflictingWebOverrides,
  type WebKeybindingDocument
} from '../../web/preload-api/keybindings/web-keybinding-normalization'
import {
  createEmptyWebKeybindingDocument,
  getWebKeybindingPlatform
} from '../../web/preload-api/keybindings/web-keybindings-api'
import { KEYBINDINGS_STORAGE_KEY } from '../../web/preload-api/web-storage'
import { isTauriRuntime } from '../core/core-client'
import { CORE_KV_KEYS, hasCoreKvCached, readCoreKv, readCoreKvSync, writeCoreKv } from '../core/core-kv-store'

const INACTIVE_ACTION_IDS = inactiveFloatingWorkspaceActionIds(false)
const listeners = new Set<(snapshot: KeybindingFileSnapshot) => void>()
let snapshotGeneration = 0

function normalizeDoc(raw: WebKeybindingDocument): WebKeybindingDocument {
  return {
    version: 1,
    keybindings: isJsonObject(raw.keybindings) ? (raw.keybindings as KeybindingOverrides) : {},
    platforms: isJsonObject(raw.platforms)
      ? (raw.platforms as Partial<Record<KeybindingPlatform, KeybindingOverrides>>)
      : {}
  }
}

function buildSnapshot(doc: WebKeybindingDocument): KeybindingFileSnapshot {
  const platform = getWebKeybindingPlatform()
  const diagnostics: KeybindingFileDiagnostic[] = []
  const commonOverrides = normalizeStoredWebOverrides(doc.keybindings, 'keybindings', diagnostics)
  const platformOverrides = normalizeWebPlatformOverrides(doc.platforms, diagnostics)
  const overrides = removeConflictingWebOverrides(
    platform,
    resolveKeybindingOverrides(
      platform,
      { ...commonOverrides, ...platformOverrides[platform] },
      {},
      INACTIVE_ACTION_IDS
    ),
    diagnostics,
    INACTIVE_ACTION_IDS
  )
  snapshotGeneration += 1
  return {
    path: isTauriRuntime() ? 'Pandora core settings' : 'Browser local storage',
    platform,
    exists: isTauriRuntime()
      ? hasCoreKvCached(CORE_KV_KEYS.KEYBINDINGS)
      : window.localStorage.getItem(KEYBINDINGS_STORAGE_KEY) !== null,
    overrides,
    floatingWorkspaceShortcutsActive: false,
    generation: snapshotGeneration,
    defaultOverrides: {},
    commonOverrides,
    platformOverrides,
    diagnostics
  }
}

function resolveCandidateOverrides(
  actionId: KeybindingActionId,
  bindings: string[] | null,
  current: KeybindingFileSnapshot
): { normalized: string[] | null; candidate: KeybindingOverrides } {
  const normalized =
    bindings === null
      ? getKeybindingResetBindings(actionId, current.platform, current.commonOverrides)
      : normalizeKeybindingArrayForAction(actionId, bindings)
  if (normalized !== null && !Array.isArray(normalized)) {
    throw new Error(normalized.ok ? 'Unable to parse shortcut.' : normalized.error)
  }
  const candidate: KeybindingOverrides = {
    ...current.commonOverrides,
    ...current.platformOverrides[current.platform]
  }
  if (normalized === null) {
    const common = current.commonOverrides[actionId]
    if (common) candidate[actionId] = common
    else delete candidate[actionId]
  } else {
    candidate[actionId] = normalized
  }
  return { normalized, candidate }
}

async function setKeybindingAction(
  actionId: KeybindingActionId,
  bindings: string[] | null
): Promise<KeybindingFileSnapshot> {
  if (!isKeybindingActionId(actionId)) {
    throw new Error(`Unknown keybinding action "${String(actionId)}".`)
  }
  const doc = normalizeDoc(
    await readCoreKv(CORE_KV_KEYS.KEYBINDINGS, KEYBINDINGS_STORAGE_KEY, createEmptyWebKeybindingDocument())
  )
  const current = buildSnapshot(doc)
  const { normalized, candidate } = resolveCandidateOverrides(actionId, bindings, current)
  const blocking = findKeybindingConflicts(
    current.platform,
    resolveKeybindingOverrides(current.platform, candidate, {}, INACTIVE_ACTION_IDS),
    { includeMainProcessInterception: true, ignoredActionIds: INACTIVE_ACTION_IDS }
  ).find((conflict) => conflict.actionIds.includes(actionId))
  if (blocking) {
    throw new Error(
      `${formatKeybindingList([blocking.binding], current.platform)} conflicts with another shortcut.`
    )
  }

  const activePlatform: KeybindingOverrides = { ...current.platformOverrides[current.platform] }
  if (normalized === null) delete activePlatform[actionId]
  else activePlatform[actionId] = normalized

  const nextDoc: WebKeybindingDocument = {
    version: 1,
    keybindings: current.commonOverrides,
    platforms: {
      ...current.platformOverrides,
      darwin: current.platformOverrides.darwin ?? {},
      linux: current.platformOverrides.linux ?? {},
      win32: current.platformOverrides.win32 ?? {},
      [current.platform]: activePlatform
    }
  }
  await writeCoreKv(CORE_KV_KEYS.KEYBINDINGS, KEYBINDINGS_STORAGE_KEY, nextDoc)
  const snapshot = buildSnapshot(nextDoc)
  for (const listener of listeners) listener(snapshot)
  return snapshot
}

function getSyncSnapshot(): KeybindingFileSnapshot {
  const doc = normalizeDoc(
    readCoreKvSync(CORE_KV_KEYS.KEYBINDINGS, KEYBINDINGS_STORAGE_KEY, createEmptyWebKeybindingDocument())
  )
  return buildSnapshot(doc)
}

export function createTauriKeybindingsApi(): KeybindingsApi {
  return {
    get: async () =>
      buildSnapshot(
        normalizeDoc(
          await readCoreKv(
            CORE_KV_KEYS.KEYBINDINGS,
            KEYBINDINGS_STORAGE_KEY,
            createEmptyWebKeybindingDocument()
          )
        )
      ),
    ensureFile: async () => getSyncSnapshot(),
    setAction: ({ actionId, bindings }) => setKeybindingAction(actionId, bindings),
    reload: async () => {
      const snapshot = getSyncSnapshot()
      for (const listener of listeners) listener(snapshot)
      return snapshot
    },
    openFile: async () => getSyncSnapshot(),
    revealFile: async () => getSyncSnapshot(),
    onChanged: (callback) => {
      listeners.add(callback)
      return () => {
        listeners.delete(callback)
      }
    }
  }
}
