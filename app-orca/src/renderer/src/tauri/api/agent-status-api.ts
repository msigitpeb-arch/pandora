import type { AgentStatusApi } from '../../../../preload/api/agent-status/agent-status-api'
import { noopUnsubscribe } from '../../web/preload-api/web-storage'

export function createTauriAgentStatusApi(): AgentStatusApi {
  return {
    onSet: () => noopUnsubscribe,
    onClear: () => noopUnsubscribe,
    getSnapshot: async () => [],
    inferInterrupt: async () => false,
    inferQuestionAnswered: async () => false,
    hasVerifiableAgentProcess: async () => false,
    onMigrationUnsupported: () => noopUnsubscribe,
    onMigrationUnsupportedClear: () => noopUnsubscribe,
    onLegacyWorkerTerminalRecovery: () => noopUnsubscribe,
    onRestartOffersChanged: () => noopUnsubscribe,
    hasRestartOffers: async () => false,
    getMigrationUnsupportedSnapshot: async () => [],
    drop: () => {},
    reconcileEndedProcess: () => {},
    dropByTabPrefix: () => {},
    retirePaneAuthority: () => {},
    restorePaneAuthority: () => {},
    transferPaneAuthority: () => {},
    publishListVerdicts: () => {}
  }
}
