import type { PtyApi } from '../../../../preload/api/terminal/pty-api'
import type { TerminalProcessInspection } from '../../../../shared/terminal/pty/lifecycle/terminal-process-inspection'
import { noopUnsubscribe } from '../../web/preload-api/web-storage'

export function createTauriPtyStubs(): Partial<PtyApi> {
  return {
    onDetached: () => noopUnsubscribe,
    onHeldInputRefused: () => noopUnsubscribe,
    onDeliveryResyncRequest: () => noopUnsubscribe,
    respondDeliveryResync: () => {},
    onSerializeBufferRequest: () => noopUnsubscribe,
    onClearBufferRequest: () => noopUnsubscribe,
    onResetInputModesRequest: () => noopUnsubscribe,
    onModelRestoreNeeded: () => noopUnsubscribe,
    onHiddenOutputActivity: () => noopUnsubscribe,
    onSideEffect: () => noopUnsubscribe,
    onWriteUnavailable: () => noopUnsubscribe,
    getSideEffectSnapshot: async () => null,
    ackData: () => {},
    rendererDispatcherReady: () => {},
    hasChildProcesses: async () => false,
    getForegroundProcess: async () => null,
    inspectProcess: async (): Promise<TerminalProcessInspection> => ({
      foregroundProcess: null,
      hasChildProcesses: false
    }),
    confirmForegroundProcess: async () => null,
    getAuthoritativeBufferSnapshotCapabilities: async (ids) =>
      ids.map((id) => ({ id, authoritative: false })),
    getMainBufferSnapshot: async () => null,
    sleepAdmitted: async () => ({ admitted: false, terminalHandle: null }),
    reportRendererSerializerReady: async () => undefined,
    openedBeforeClaudeAccounts: async () => false,
    claudeDiffPanelMayAutoOpen: async () => false,
    readNewerDaemonHeldScreen: async () => null,
    declarePendingPaneSerializer: async () => 0,
    settlePaneSerializer: async () => undefined,
    clearPendingPaneSerializer: async () => undefined,
    getTerminalAttention: async () => ({}),
    signal: () => {},
    clearBuffer: () => {},
    claimViewport: () => {},
    reportGeometry: () => {},
    setActiveRendererPty: () => {},
    setRendererPtyVisible: () => {},
    setHiddenRendererPty: () => {},
    setPtyDeliveryInterest: () => {},
    noteUserInput: () => {},
    ackColdRestore: () => {},
    ackHiddenOutputRestoreApplied: () => {},
    cancelRunningWorkCheck: () => {},
    resetInputModes: () => {},
    getPtyDataListenerCount: () => 0,
    publishTerminalViewAttributes: () => {},
    // Why: these inspect Orca's own PTY daemon, which the Rust core replaces; same answers as the web build.
    management: {
      asyncIoHealth: async () => ({ state: 'unsupported' }),
      listSessions: async () => ({ sessions: [], degraded: false }),
      killAll: async () => ({ killedCount: 0, remainingCount: 0, killedSessionIds: [] }),
      killOne: async () => ({ success: false }),
      restart: async () => ({ success: false }),
      macTccAttribution: async () => ({ health: 'unknown', folderAccessMismatch: null }),
      resetFolderAccess: async () => ({ outcome: 'unsupported' }),
      severedDaemon: async () => ({ severed: null }),
      restartSeveredDaemon: async () => ({ status: 'refused', reason: 'not-severed' })
    } satisfies PtyApi['management']
  }
}
