import type { WorktreeApi } from '../../../../preload/api/workspaces/worktree-api'

type WorktreeUnsupportedKeys =
  | 'listRetiredNames'
  | 'onCreateProgress'
  | 'prefetchCreateBase'
  | 'resolvePrBase'
  | 'resolveMrBase'
  | 'sleep'
  | 'sleepReopened'
  | 'resumeSleptPane'
  | 'retireStrandedSleepRecord'
  | 'forgetLocal'
  | 'forceDeletePreservedBranch'
  | 'listLineage'
  | 'updateLineage'
  | 'persistSortOrder'
  | 'getBranchRenameFailureOutput'
  | 'getBranchAutoRenameRetryAvailability'
  | 'retryBranchAutoRename'
  | 'dismissBranchAutoRename'
  | 'waitBranchAutoRenameAttempt'
  | 'onBranchAutoRenameAttempt'
  | 'onGitStatusMetadataChanged'
  | 'onMetadataSet'
  | 'onHeadIdentitiesChanged'
  | 'onBaseStatus'
  | 'onRemoteBranchConflict'

export type WorktreeUnsupportedApi = Pick<WorktreeApi, WorktreeUnsupportedKeys>

const noop = async (): Promise<void> => undefined
const noopUnsub = (): (() => void) => () => {}

export function createWorktreeUnsupportedApi(): WorktreeUnsupportedApi {
  return {
    listRetiredNames: async () => ({ exhaustedTiers: 0, names: [] }),
    onCreateProgress: noopUnsub,
    prefetchCreateBase: noop,
    resolvePrBase: async () => ({ error: 'PR base tidak tersedia di mode Tauri' }),
    resolveMrBase: async () => ({ error: 'MR base tidak tersedia di mode Tauri' }),
    sleep: async () => [],
    sleepReopened: noop,
    resumeSleptPane: async () => false,
    retireStrandedSleepRecord: noop,
    forgetLocal: async () => ({}),
    forceDeletePreservedBranch: async () => ({ deleted: true }),
    listLineage: async () => ({ lineage: {}, workspaceLineage: {} }),
    updateLineage: async () => ({ lineage: null, workspaceLineage: null }),
    persistSortOrder: noop,
    getBranchRenameFailureOutput: async () => null,
    getBranchAutoRenameRetryAvailability: async () => ({
      available: false,
      runningAttemptId: null
    }),
    retryBranchAutoRename: async () => ({
      attemptId: null,
      outcome: { kind: 'ineligible', reason: 'unavailable' },
      finishedAt: 0
    }),
    dismissBranchAutoRename: async () => ({ dismissed: false }),
    waitBranchAutoRenameAttempt: async () => null,
    onBranchAutoRenameAttempt: noopUnsub,
    onGitStatusMetadataChanged: noopUnsub,
    onMetadataSet: noopUnsub,
    onHeadIdentitiesChanged: noopUnsub,
    onBaseStatus: noopUnsub,
    onRemoteBranchConflict: noopUnsub
  }
}
