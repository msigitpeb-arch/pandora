import { getCurrentWindow } from '@tauri-apps/api/window'
import type { UiWindowApi } from '../../../../preload/api/window-ui/ui-window-api'
import { noopUnsubscribe } from '../../web/preload-api/web-storage'

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

function subscribeWindowMaximize(callback: (maximized: boolean) => void): () => void {
  if (!isTauriRuntime()) {
    return noopUnsubscribe
  }
  let disposed = false
  let unlisten: (() => void) | null = null
  const win = getCurrentWindow()

  void win
    .onResized(() => {
      if (disposed) return
      void win.isMaximized().then((maximized) => {
        if (!disposed) callback(maximized)
      })
    })
    .then((fn) => {
      if (disposed) {
        fn()
      } else {
        unlisten = fn
      }
    })

  return () => {
    disposed = true
    unlisten?.()
    unlisten = null
  }
}

export function createTauriUiWindowApi(): Partial<UiWindowApi> {
  return {
    hasNativeTitleBarOverlay: false,
    readClipboardText: async () => {
      try {
        return (await navigator.clipboard?.readText()) ?? ''
      } catch (err: unknown) {
        console.warn('Gagal membaca clipboard:', err)
        return ''
      }
    },
    writeClipboardText: async (text: string) => {
      try {
        await navigator.clipboard?.writeText(text)
      } catch (err: unknown) {
        console.warn('Gagal menulis clipboard:', err)
      }
    },
    minimize: () => {
      if (isTauriRuntime()) void getCurrentWindow().minimize()
    },
    maximize: () => {
      if (isTauriRuntime()) void getCurrentWindow().toggleMaximize()
    },
    isMaximized: async () => (isTauriRuntime() ? getCurrentWindow().isMaximized() : false),
    onMaximizeChanged: subscribeWindowMaximize,
    requestClose: () => {
      if (isTauriRuntime()) void getCurrentWindow().close()
    },
    confirmWindowClose: () => {
      if (isTauriRuntime()) void getCurrentWindow().close()
    },
    cancelWindowClose: () => {},
    onWindowCloseRequested: () => noopUnsubscribe
  }
}
