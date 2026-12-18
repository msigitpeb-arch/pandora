import type { AgentStatusApi } from '../../../../preload/api/agent-status/agent-status-api'
import type {
  AgentStatusClearIpcPayload,
  AgentStatusIpcPayload
} from '../../../../shared/agent-status/contracts/agent-status-ipc-payload'
import type { AgentStatusState } from '../../../../shared/agent-status/contracts/agent-status-types'
import { noopUnsubscribe } from '../../web/preload-api/web-storage'
import { coreCall, isTauriRuntime, onCoreEvent } from '../core/core-client'
import { getPaneKeyByPtyId } from './pty-window-tab-registry'
import { toOrcaAgentId } from './tauri-agent-catalog'

interface CoreAgentStatusPayload {
  pane_id?: number | string
  agent?: string
  state?: string
}

type SetCallback = (data: AgentStatusIpcPayload) => void
type ClearCallback = (data: AgentStatusClearIpcPayload) => void

function mapCoreState(state: string | undefined): AgentStatusState | null {
  if (state === 'working') return 'working'
  if (state === 'blocked') return 'blocked'
  // Core `idle` means turn completed and waiting at prompt; Orca `waiting` is Needs You attention.
  if (state === 'idle') return 'done'
  return null
}

function buildStatusPayload(args: {
  paneKey: string
  agent: string | undefined
  state: AgentStatusState
  now: number
  stateStartedAt: number
}): AgentStatusIpcPayload {
  const sep = args.paneKey.indexOf(':')
  const tabId = sep > 0 ? args.paneKey.slice(0, sep) : undefined
  const agentType = args.agent ? (toOrcaAgentId(args.agent) ?? args.agent) : undefined
  return {
    state: args.state,
    prompt: '',
    ...(agentType ? { agentType } : {}),
    paneKey: args.paneKey,
    ...(tabId ? { tabId } : {}),
    connectionId: null,
    receivedAt: args.now,
    stateStartedAt: args.stateStartedAt
  }
}

export function createTauriAgentStatusApi(): AgentStatusApi {
  const setListeners = new Set<SetCallback>()
  const clearListeners = new Set<ClearCallback>()
  const stateStartedByPaneKey = new Map<string, { state: AgentStatusState; startedAt: number }>()
  let unsubCore: (() => void) | null = null
  let lastEventAt = 0

  function nextTimestamp(): number {
    lastEventAt = Math.max(Date.now(), lastEventAt + 1)
    return lastEventAt
  }

  function resolveStateStartedAt(paneKey: string, state: AgentStatusState, now: number): number {
    const tracked = stateStartedByPaneKey.get(paneKey)
    if (tracked && tracked.state === state) {
      return tracked.startedAt
    }
    stateStartedByPaneKey.set(paneKey, { state, startedAt: now })
    return now
  }

  function handleStatusChanged(ev: CoreAgentStatusPayload): void {
    if (ev.pane_id === undefined || ev.pane_id === null) return
    const paneKey = getPaneKeyByPtyId(String(ev.pane_id))
    if (!paneKey) return
    if (ev.state === 'done') {
      stateStartedByPaneKey.delete(paneKey)
      for (const cb of clearListeners) {
        cb({ paneKey })
      }
      return
    }
    const mapped = mapCoreState(ev.state)
    if (!mapped) return
    const now = nextTimestamp()
    const payload = buildStatusPayload({
      paneKey,
      agent: ev.agent,
      state: mapped,
      now,
      stateStartedAt: resolveStateStartedAt(paneKey, mapped, now)
    })
    for (const cb of setListeners) {
      cb(payload)
    }
  }

  function syncCoreSubscription(): void {
    const total = setListeners.size + clearListeners.size
    if (total > 0 && !unsubCore) {
      unsubCore = onCoreEvent<CoreAgentStatusPayload>('status_changed', handleStatusChanged)
    } else if (total === 0 && unsubCore) {
      unsubCore()
      unsubCore = null
    }
  }

  return {
    onSet: (callback) => {
      if (!isTauriRuntime()) return noopUnsubscribe
      setListeners.add(callback)
      syncCoreSubscription()
      return () => {
        setListeners.delete(callback)
        syncCoreSubscription()
      }
    },
    onClear: (callback) => {
      if (!isTauriRuntime()) return noopUnsubscribe
      clearListeners.add(callback)
      syncCoreSubscription()
      return () => {
        clearListeners.delete(callback)
        syncCoreSubscription()
      }
    },
    getSnapshot: async () => {
      if (!isTauriRuntime()) return []
      const rows = await coreCall<CoreAgentStatusPayload[]>('agent.status_list', {})
      if (!Array.isArray(rows)) return []
      const now = nextTimestamp()
      const payloads: AgentStatusIpcPayload[] = []
      for (const row of rows) {
        if (!row || row.pane_id === undefined || row.pane_id === null || row.state === 'done') {
          continue
        }
        const mapped = mapCoreState(row.state)
        const paneKey = getPaneKeyByPtyId(String(row.pane_id))
        if (!mapped || !paneKey) continue
        payloads.push(
          buildStatusPayload({
            paneKey,
            agent: row.agent,
            state: mapped,
            now,
            stateStartedAt: resolveStateStartedAt(paneKey, mapped, now)
          })
        )
      }
      return payloads
    },
    inferInterrupt: async () => false,
    inferQuestionAnswered: async () => false,
    hasVerifiableAgentProcess: async () => false,
    onMigrationUnsupported: () => noopUnsubscribe,
    onMigrationUnsupportedClear: () => noopUnsubscribe,
    onLegacyWorkerTerminalRecovery: () => noopUnsubscribe,
    onRestartOffersChanged: () => noopUnsubscribe,
    hasRestartOffers: async () => false,
    getMigrationUnsupportedSnapshot: async () => [],
    drop: (paneKey) => {
      stateStartedByPaneKey.delete(paneKey)
    },
    reconcileEndedProcess: (paneKey) => {
      stateStartedByPaneKey.delete(paneKey)
    },
    dropByTabPrefix: (tabId) => {
      const prefix = `${tabId}:`
      for (const key of stateStartedByPaneKey.keys()) {
        if (key.startsWith(prefix)) stateStartedByPaneKey.delete(key)
      }
    },
    retirePaneAuthority: () => {},
    restorePaneAuthority: () => {},
    transferPaneAuthority: () => {},
    publishListVerdicts: () => {}
  }
}
