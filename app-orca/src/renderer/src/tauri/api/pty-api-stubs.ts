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
    management: {
      asyncIoHealth: async () => ({ state: 'unsupported' }),
      // Why: Pandora has no PTY daemon to attribute macOS TCC grants to; 'unknown' keeps the banner hidden.
      macTccAttribution: async () => ({ health: 'unknown', folderAccessMismatch: null })
    } as Partial<PtyApi['management']> as PtyApi['management']
  }
}
