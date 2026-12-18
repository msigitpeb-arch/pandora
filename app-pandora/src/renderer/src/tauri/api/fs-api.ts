import { invoke } from '@tauri-apps/api/core'
import type { FilesystemApi } from '../../../../preload/api/filesystem/filesystem-api'
import type { FileWriteResult } from '../../../../shared/file-write/file-write-disk-precondition'
import {
  getDiskBaselineSignature,
  getWrittenContentDiskSignature
} from '../../../../shared/file-write/disk-baseline-signature'
import { coreCall, isTauriRuntime, onCoreEvent } from '../core/core-client'
import { noopUnsubscribe } from '../../web/preload-api/web-storage'
import {
  type CoreDirEntry,
  type CoreFsChangedEvent,
  type CoreReadFileResult,
  type CoreSearchResult,
  type CoreStatResult,
  type CoreWriteFileResult,
  mapCoreExistsResults,
  mapCoreFsChanged,
  mapCoreSearchResult,
  mapCoreStat,
  normalizeFsPathKey
} from './fs-mapping'
import { resolveGitFsChangeDebounceMs } from './git-change-signal'
import { createFsUnsupportedApi } from './fs-unsupported'

interface CachedMtime {
  mtimeMs: number
  signature?: string
}

function isDiskConflictError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err)
  return /file changed on disk/i.test(message)
}

export function subscribeCoreGitFsChanged(
  onWorktreeChanged: (worktreePath: string, debounceMs: number) => void
): () => void {
  return onCoreEvent<CoreFsChangedEvent>('fs_changed', (ev) => {
    const rootPath = typeof ev?.rootPath === 'string' ? ev.rootPath.trim() : ''
    const debounceMs = rootPath ? resolveGitFsChangeDebounceMs(ev) : null
    if (rootPath && debounceMs !== null) {
      onWorktreeChanged(rootPath, debounceMs)
    }
  })
}

function isAttachmentImagePath(filePath: string): boolean {
  if (!/\.(?:png|jpe?g|gif|webp)$/i.test(filePath)) {
    return false
  }
  return filePath.split(/[\\/]/).some((seg) => seg.toLowerCase() === 'attachments')
}

export function createTauriFsApi(): FilesystemApi['fs'] {
  const mtimeByPath = new Map<string, CachedMtime>()

  function recordMtime(filePath: string, mtimeMs: number, signature?: string): void {
    const key = normalizeFsPathKey(filePath)
    const prev = mtimeByPath.get(key)
    const nextSignature =
      signature !== undefined ? signature : prev?.mtimeMs === mtimeMs ? prev.signature : undefined
    mtimeByPath.set(key, { mtimeMs, ...(nextSignature !== undefined ? { signature: nextSignature } : {}) })
  }

  return {
    ...createFsUnsupportedApi(),

    readDir: async ({ dirPath }) => coreCall<CoreDirEntry[]>('fs.read_dir', { dirPath }),

    readFile: async ({ filePath, access }) => {
      if (access?.kind === 'chat-image' && isTauriRuntime()) {
        return invoke<{ content: string; isBinary: boolean; size: number; mimeType?: string }>(
          'read_image_preview',
          { path: filePath }
        )
      }
      if (access?.kind === 'user-file' && isAttachmentImagePath(filePath) && isTauriRuntime()) {
        return invoke<{ content: string; isBinary: boolean; size: number; mimeType?: string }>(
          'read_attachment_image',
          { path: filePath }
        )
      }
      const res = await coreCall<CoreReadFileResult>('fs.read_file', { filePath })
      const fileIdentity = res.isBinary ? undefined : getDiskBaselineSignature(res.content)
      recordMtime(filePath, res.mtimeMs, fileIdentity)
      return {
        content: res.content,
        isBinary: res.isBinary,
        size: res.size,
        ...(fileIdentity !== undefined ? { fileIdentity } : {})
      }
    },

    writeFile: async ({ filePath, content, diskPrecondition }): Promise<FileWriteResult> => {
      const cached = diskPrecondition ? mtimeByPath.get(normalizeFsPathKey(filePath)) : undefined
      if (
        diskPrecondition &&
        cached?.signature !== undefined &&
        cached.signature !== diskPrecondition.expectedSignature
      ) {
        return { ok: false, diskConflict: 'changed' }
      }
      const params: Record<string, unknown> = { filePath, content }
      if (diskPrecondition && cached !== undefined) {
        params.expectedMtimeMs = cached.mtimeMs
      }
      try {
        const res = await coreCall<CoreWriteFileResult>('fs.write_file', params)
        recordMtime(filePath, res.mtimeMs, getWrittenContentDiskSignature(content))
        return { ok: true }
      } catch (err) {
        if (diskPrecondition && isDiskConflictError(err)) {
          return { ok: false, diskConflict: 'changed' }
        }
        throw err
      }
    },

    stat: async ({ filePath, access }) => {
      try {
        const res = await coreCall<CoreStatResult>('fs.stat', { filePath })
        recordMtime(filePath, res.mtimeMs)
        return mapCoreStat(res)
      } catch (err) {
        if ((access?.kind === 'user-file' || access?.kind === 'chat-image') && isTauriRuntime()) {
          const res = await invoke<CoreStatResult>('stat_local_file', { path: filePath })
          recordMtime(filePath, res.mtimeMs)
          return mapCoreStat(res)
        }
        throw err
      }
    },

    pathExists: async ({ filePath }) => {
      const results = await coreCall<boolean[]>('fs.exists', { paths: [filePath] })
      return Boolean(results[0])
    },

    pathsExist: async ({ filePaths }) => {
      if (filePaths.length === 0) return []
      const results = await coreCall<boolean[]>('fs.exists', { paths: filePaths })
      return mapCoreExistsResults(results)
    },

    createFile: async ({ filePath }) => {
      await coreCall('fs.create_file', { filePath })
    },

    createDir: async ({ dirPath }) => {
      await coreCall('fs.create_dir', { dirPath })
    },

    rename: async ({ oldPath, newPath }) => {
      await coreCall('fs.rename', { oldPath, newPath })
      const oldKey = normalizeFsPathKey(oldPath)
      const prev = mtimeByPath.get(oldKey)
      if (prev) {
        mtimeByPath.delete(oldKey)
        mtimeByPath.set(normalizeFsPathKey(newPath), prev)
      }
    },

    deletePath: async ({ targetPath, recursive }) => {
      await coreCall('fs.delete', { targetPath, recursive: Boolean(recursive) })
      mtimeByPath.delete(normalizeFsPathKey(targetPath))
    },

    listFiles: async ({ rootPath, searchQuery, nameFilter, maxResults, includeIgnored }) => {
      const query = searchQuery ?? nameFilter
      return coreCall<string[]>('fs.list_files', {
        rootPath,
        ...(query !== undefined ? { query } : {}),
        ...(maxResults !== undefined ? { maxResults } : {}),
        ...(includeIgnored !== undefined ? { includeIgnored } : {})
      })
    },

    cancelListFiles: async () => undefined,
    cancelSearch: async () => undefined,

    search: async ({ rootPath, query, useRegex, caseSensitive, maxResults }) => {
      const res = await coreCall<CoreSearchResult>('fs.search', {
        rootPath,
        query,
        isRegex: Boolean(useRegex),
        caseSensitive: Boolean(caseSensitive),
        ...(maxResults !== undefined ? { maxResults } : {})
      })
      return mapCoreSearchResult(rootPath, query, res)
    },

    watchWorktree: async ({ worktreePath }) => {
      try {
        await coreCall('fs.watch', { rootPath: worktreePath })
        return 'watching'
      } catch {
        return 'unavailable'
      }
    },

    unwatchWorktree: async ({ worktreePath }) => {
      await coreCall('fs.unwatch', { rootPath: worktreePath }).catch(() => undefined)
      return undefined
    },

    onFsChanged: (callback) =>
      onCoreEvent<CoreFsChangedEvent>('fs_changed', (ev) => {
        const mapped = mapCoreFsChanged(ev)
        if (mapped) {
          callback(mapped)
        }
      }),

    onWatchPaused: () => noopUnsubscribe
  }
}
