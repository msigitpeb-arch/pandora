import type { PreloadApi } from '../../../../preload/api-types'
import { GIT_HISTORY_DEFAULT_LIMIT } from '../../../../shared/git/history/git-history-types'
import { coreCall, onCoreEvent } from '../core/core-client'
import {
  type CoreBranchCompareResult,
  type CoreGitDiffResult,
  type CoreGitStatusResult,
  type CoreHistoryEntry,
  type CoreUpstreamStatusResult,
  mapCoreBranchCompare,
  mapCoreBranchCompareError,
  mapCoreGitDiff,
  mapCoreGitStatus,
  mapCoreHistoryResult,
  mapCoreUpstreamStatus
} from './git-status-mapping'
import { createGitUnsupportedApi } from './git-unsupported'

export function subscribeCoreGitChanged(
  onWorktreeChanged: (worktreePath: string) => void
): () => void {
  return onCoreEvent<{ worktreePath?: string }>('git_changed', (ev) => {
    const worktreePath = typeof ev?.worktreePath === 'string' ? ev.worktreePath.trim() : ''
    if (worktreePath) {
      onWorktreeChanged(worktreePath)
    }
  })
}

export function createTauriGitApi(): PreloadApi['git'] {
  return {
    ...createGitUnsupportedApi(),

    status: async ({ worktreePath }) => {
      const res = await coreCall<CoreGitStatusResult>('git.status', { worktreePath })
      return mapCoreGitStatus(res)
    },

    cancelStatus: async () => undefined,

    checkIgnored: async ({ worktreePath, paths }) => {
      if (paths.length === 0) return []
      return coreCall<string[]>('git.check_ignored', { worktreePath, paths })
    },

    diff: async ({ worktreePath, filePath, staged, oldPath }) => {
      const res = await coreCall<CoreGitDiffResult>('git.diff', {
        worktreePath,
        filePath,
        staged,
        ...(oldPath !== undefined ? { oldPath } : {})
      })
      return mapCoreGitDiff(res)
    },

    branchCompare: async ({ worktreePath, baseRef }) => {
      try {
        const res = await coreCall<CoreBranchCompareResult>('git.branch_compare', {
          worktreePath,
          baseRef
        })
        return mapCoreBranchCompare(res)
      } catch (err) {
        return mapCoreBranchCompareError(baseRef, err)
      }
    },

    upstreamStatus: async ({ worktreePath }) => {
      const res = await coreCall<CoreUpstreamStatusResult>('git.upstream_status', { worktreePath })
      return mapCoreUpstreamStatus(res)
    },

    history: async ({ worktreePath, limit, skip }) => {
      const effectiveLimit = limit ?? GIT_HISTORY_DEFAULT_LIMIT
      const res = await coreCall<CoreHistoryEntry[]>('git.history', {
        worktreePath,
        limit: effectiveLimit,
        ...(skip !== undefined ? { skip } : {})
      })
      return mapCoreHistoryResult(res, effectiveLimit, skip)
    },

    conflictOperation: async () => 'unknown',
    mutationInFlight: async () => ({ inFlight: false }),

    stage: async ({ worktreePath, filePath }) => {
      await coreCall('git.stage', { worktreePath, paths: [filePath] })
    },

    bulkStage: async ({ worktreePath, filePaths }) => {
      if (filePaths.length === 0) return
      await coreCall('git.stage', { worktreePath, paths: filePaths })
    },

    unstage: async ({ worktreePath, filePath }) => {
      await coreCall('git.unstage', { worktreePath, paths: [filePath] })
    },

    bulkUnstage: async ({ worktreePath, filePaths }) => {
      if (filePaths.length === 0) return
      await coreCall('git.unstage', { worktreePath, paths: filePaths })
    },

    discard: async ({ worktreePath, filePath }) => {
      await coreCall('git.discard', { worktreePath, paths: [filePath] })
    },

    bulkDiscard: async ({ worktreePath, filePaths }) => {
      if (filePaths.length === 0) return
      await coreCall('git.discard', { worktreePath, paths: filePaths })
    },

    commit: async ({ worktreePath, message }) => {
      try {
        await coreCall<{ sha: string }>('git.commit', { worktreePath, message })
        return { success: true }
      } catch (err) {
        return {
          success: false,
          error: err instanceof Error ? err.message : String(err)
        }
      }
    },

    fetch: async ({ worktreePath }) => {
      await coreCall('git.fetch', { worktreePath })
    },

    pull: async ({ worktreePath }) => {
      await coreCall('git.pull', { worktreePath })
    },

    push: async ({ worktreePath }) => {
      await coreCall('git.push', { worktreePath })
    }
  }
}
