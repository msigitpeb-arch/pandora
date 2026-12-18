import type { PreloadApi } from '../../../../preload/api-types'
import { noopUnsubscribe } from '../../web/preload-api/web-storage'

export function createTauriFsStubApi(): PreloadApi['fs'] {
  return {
    readDir: async () => [],
    listFiles: async () => [],
    listMarkdownDocuments: async () => [],
    pathsExist: async () => [],
    pathExists: async () => false,
    resolveSymlinkedFiles: async ({ filePaths }) => filePaths.map(() => null),
    findSymlinkBelowRoot: async () => null,
    watchWorktree: async () => undefined,
    unwatchWorktree: async () => undefined,
    cancelListFiles: async () => undefined,
    cancelSearch: async () => undefined,
    onFsChanged: () => noopUnsubscribe,
    onWatchPaused: () => noopUnsubscribe,
    onLocalLogTailChanged: () => noopUnsubscribe,
    onAgentSessionAttachmentUploadProgress: () => noopUnsubscribe
  } as Partial<PreloadApi['fs']> as PreloadApi['fs']
}
