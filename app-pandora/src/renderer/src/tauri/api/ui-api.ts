import { invoke } from '@tauri-apps/api/core'
import type { UiWindowApi } from '../../../../preload/api/window-ui/ui-window-api'
import type { UiCommandEventApi } from '../../../../preload/api/window-ui/ui-command-event-api'
import { noopUnsubscribe } from '../../web/preload-api/web-storage'
import { isTauriRuntime } from '../core/core-client'

async function extractImageBytes(
  args: Parameters<UiWindowApi['saveClipboardImageAsTempFile']>[0]
): Promise<{ bytes: Uint8Array; mime: string } | null> {
  if (args?.png) {
    return { bytes: args.png, mime: 'image/png' }
  }
  if (args?.eventImageBytes) {
    return { bytes: args.eventImageBytes, mime: 'image/png' }
  }
  if (args?.eventImage) {
    const buf = await args.eventImage.arrayBuffer()
    return { bytes: new Uint8Array(buf), mime: args.eventImage.type || 'image/png' }
  }
  return null
}

export function createTauriUiApi(): Partial<UiWindowApi & UiCommandEventApi> {
  return {
    onSystemResumed: () => noopUnsubscribe,
    saveClipboardImageAsTempFile: async (args) => {
      if (!isTauriRuntime()) return null
      const payload = await extractImageBytes(args)
      if (!payload) return null
      return invoke<string>('save_pasted_image', {
        orchId: null,
        mime: payload.mime,
        bytes: Array.from(payload.bytes)
      })
    }
  }
}
