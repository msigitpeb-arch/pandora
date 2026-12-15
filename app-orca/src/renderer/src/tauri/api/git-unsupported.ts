import type { PreloadApi } from '../../../../preload/api-types'
import { discoverTauriCommitMessageModels } from './git-commit-message-models'

type GitUnsupportedKeys =
  | 'setStatusUpstreamRefWatch'
  | 'submoduleStatus'
  | 'atRiskLocalFiles'
  | 'cancelAtRiskLocalFiles'
  | 'findHugeFoldersToIgnore'
  | 'refs'
  | 'commitCompare'
  | 'branchDiff'
  | 'commitDiff'
  | 'discoverCommitMessageModels'
  | 'remoteFileUrl'
  | 'remoteCommitUrl'
  | 'blame'
  | 'appendGitignore'
  | 'abortMerge'
  | 'abortRebase'
  | 'continueRebase'
  | 'rebaseAutoStash'
  | 'syncFork'
  | 'fastForward'
  | 'rebaseFromBase'
  | 'createBranch'
  | 'cherryPick'
  | 'revert'
  | 'sequencerAbort'
  | 'sequencerContinue'
  | 'completeMerge'
  | 'generateCommitMessage'
  | 'cancelGenerateCommitMessage'
  | 'generatePullRequestFields'
  | 'cancelGeneratePullRequestFields'
  | 'resolveConflict'

export type GitUnsupportedApi = Pick<PreloadApi['git'], GitUnsupportedKeys>

const noop = async (): Promise<void> => undefined

export function createGitUnsupportedApi(): GitUnsupportedApi {
  return {
    setStatusUpstreamRefWatch: noop,
    submoduleStatus: async () => ({ entries: [], conflictOperation: 'unknown' }),
    atRiskLocalFiles: async () => ({ count: 0, samplePaths: [], complete: true }),
    cancelAtRiskLocalFiles: noop,
    findHugeFoldersToIgnore: async () => [],
    refs: async () => [],
    commitCompare: async ({ commitId }) => ({
      summary: {
        commitOid: commitId,
        parentOid: null,
        compareRef: commitId,
        baseRef: '',
        changedFiles: 0,
        status: 'error',
        errorMessage: 'git.commitCompare belum tersedia di mode Tauri'
      },
      entries: []
    }),
    branchDiff: async () => ({
      kind: 'binary',
      originalContent: '',
      modifiedContent: '',
      originalIsBinary: true,
      modifiedIsBinary: true
    }),
    commitDiff: async () => ({
      kind: 'binary',
      originalContent: '',
      modifiedContent: '',
      originalIsBinary: true,
      modifiedIsBinary: true
    }),
    discoverCommitMessageModels: (request) => discoverTauriCommitMessageModels(request),
    remoteFileUrl: async () => null,
    remoteCommitUrl: async () => null,
    blame: async () => ({ kind: 'unavailable' }),
    appendGitignore: async () => false,
    abortMerge: noop,
    abortRebase: noop,
    continueRebase: async () => ({ outcome: 'not_rebasing' }),
    rebaseAutoStash: async () => false,
    syncFork: async () => ({
      status: 'blocked',
      reason: 'missing-origin',
      originRemote: 'origin',
      upstreamRemote: 'upstream',
      ahead: 0,
      behind: 0
    }),
    fastForward: noop,
    rebaseFromBase: async () => ({}),
    createBranch: async () => ({ outcome: 'refused', message: 'createBranch belum tersedia di mode Tauri' }),
    cherryPick: async () => ({ outcome: 'refused', message: 'cherryPick belum tersedia di mode Tauri' }),
    revert: async () => ({ outcome: 'refused', message: 'revert belum tersedia di mode Tauri' }),
    sequencerAbort: noop,
    sequencerContinue: noop,
    completeMerge: async () => ({ success: false, error: 'completeMerge belum tersedia di mode Tauri' }),
    generateCommitMessage: async () => ({
      success: false,
      error: 'Pembuatan pesan commit AI belum diaktifkan di mode Tauri'
    }),
    cancelGenerateCommitMessage: noop,
    generatePullRequestFields: async () => ({
      success: false,
      error: 'Pembuatan detail PR AI belum diaktifkan di mode Tauri'
    }),
    cancelGeneratePullRequestFields: noop,
    resolveConflict: noop
  }
}
