import type { FilesystemApi } from '../../../../preload/api/filesystem/filesystem-api'

type FsUnsupportedKeys =
  | 'prepareDroppedPaths'
  | 'readFileChunk'
  | 'readPreviewRange'
  | 'grantRuntimeFilePreview'
  | 'readLocalLogTail'
  | 'startLocalLogTail'
  | 'stopLocalLogTail'
  | 'onLocalLogTailChanged'
  | 'downloadFile'
  | 'saveDownloadedFile'
  | 'startDownloadedFile'
  | 'appendDownloadedFileChunk'
  | 'finishDownloadedFile'
  | 'cancelDownloadedFile'
  | 'listMarkdownDocuments'
  | 'writeFileBytes'
  | 'copy'
  | 'saveConvertedImage'
  | 'discardConvertedImages'
  | 'findSymlinkBelowRoot'
  | 'resolveSymlinkedFiles'
  | 'importExternalPaths'
  | 'stageExternalPathsForRuntimeUpload'
  | 'uploadExternalFileToRuntime'
  | 'resolveDroppedPathsForAgent'
  | 'uploadPathsToAgentSessionAttachments'
  | 'abortAgentSessionAttachmentUpload'
  | 'onAgentSessionAttachmentUploadProgress'

export type FsUnsupportedApi = Pick<FilesystemApi['fs'], FsUnsupportedKeys>

const noop = async (): Promise<void> => undefined
const noopUnsub = (): (() => void) => () => {}

export function createFsUnsupportedApi(): FsUnsupportedApi {
  return {
    prepareDroppedPaths: async () => ({ paths: [], failures: [] }),
    readFileChunk: async () => ({ contentBase64: '', bytesRead: 0, eof: true }),
    readPreviewRange: async () => {
      throw new Error('fs.readPreviewRange belum tersedia di mode Tauri')
    },
    grantRuntimeFilePreview: async () => null,
    readLocalLogTail: async () => ({
      contentBase64: '',
      nextByteOffset: 0,
      fileSize: 0,
      fileIdentity: '',
      hasMore: false,
      reset: false
    }),
    startLocalLogTail: noop,
    stopLocalLogTail: noop,
    onLocalLogTailChanged: noopUnsub,
    downloadFile: async () => ({ canceled: true }),
    saveDownloadedFile: async () => ({ canceled: true }),
    startDownloadedFile: async () => ({ canceled: true }),
    appendDownloadedFileChunk: async () => {
      throw new Error('fs.appendDownloadedFileChunk belum tersedia di mode Tauri')
    },
    finishDownloadedFile: async () => {
      throw new Error('fs.finishDownloadedFile belum tersedia di mode Tauri')
    },
    cancelDownloadedFile: async () => ({ ok: true }),
    listMarkdownDocuments: async () => [],
    writeFileBytes: async () => {
      throw new Error('fs.writeFileBytes belum tersedia di mode Tauri')
    },
    copy: async () => {
      throw new Error('fs.copy belum tersedia di mode Tauri')
    },
    saveConvertedImage: async () => {
      throw new Error('fs.saveConvertedImage belum tersedia di mode Tauri')
    },
    discardConvertedImages: noop,
    findSymlinkBelowRoot: async () => null,
    resolveSymlinkedFiles: async ({ filePaths }) => filePaths.map(() => null),
    importExternalPaths: async ({ sourcePaths }) => ({
      results: sourcePaths.map((sourcePath) => ({
        sourcePath,
        status: 'skipped',
        reason: 'unsupported'
      }))
    }),
    stageExternalPathsForRuntimeUpload: async () => ({ sources: [] }),
    uploadExternalFileToRuntime: async () => {
      throw new Error('fs.uploadExternalFileToRuntime belum tersedia di mode Tauri')
    },
    resolveDroppedPathsForAgent: async ({ paths }) => ({
      resolvedPaths: [],
      skipped: paths.map((sourcePath) => ({ sourcePath, reason: 'unsupported' })),
      failed: []
    }),
    uploadPathsToAgentSessionAttachments: async ({ paths }) => ({
      uploaded: [],
      skipped: paths.map((sourcePath) => ({ sourcePath, reason: 'unsupported' })),
      failed: []
    }),
    abortAgentSessionAttachmentUpload: noop,
    onAgentSessionAttachmentUploadProgress: noopUnsub
  }
}
