import type { PreloadApi } from '../../../../preload/api-types'
import { noopUnsubscribe } from '../../web/preload-api/web-storage'

export function createTauriSpeechApi(): PreloadApi['speech'] {
  return {
    getCatalog: async () => [],
    getModelStates: async () => [],
    getOpenAiApiKeyStatus: async () => ({ configured: false, protection: null }),
    saveOpenAiApiKey: async () => ({ configured: false }),
    clearOpenAiApiKey: async () => ({ configured: false }),
    getOpenAiCompatibleProvider: async () => null,
    saveOpenAiCompatibleProvider: async () => undefined,
    clearOpenAiCompatibleProvider: async () => undefined,
    downloadModel: async () => undefined,
    cancelDownload: async () => undefined,
    deleteModel: async () => undefined,
    startDictation: async () => undefined,
    feedAudio: async () => false,
    stopDictation: async () => undefined,
    cancelDictation: async () => undefined,
    onPartialTranscript: () => noopUnsubscribe,
    onFinalTranscript: () => noopUnsubscribe,
    onSpeechPending: () => noopUnsubscribe,
    onDownloadProgress: () => noopUnsubscribe,
    onReady: () => noopUnsubscribe,
    onStopped: () => noopUnsubscribe,
    onError: () => noopUnsubscribe
  }
}
