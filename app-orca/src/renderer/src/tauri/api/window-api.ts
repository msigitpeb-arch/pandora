import { getCurrentWindow } from '@tauri-apps/api/window'
import type { UiWindowApi } from '../../../../preload/api/window-ui/ui-window-api'
import { noopUnsubscribe } from '../../web/preload-api/web-storage'

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

export function createTauriUiWindowApi(): Partial<UiWindowApi> {
  return {
    hasNativeTitleBarOverlay: false,
    minimize: () => {
      if (isTauriRuntime()) {
        void getCurrentWindow().minimize()
      }
    },
    maximize: () => {
      if (isTauriRuntime()) {
        void getCurrentWindow().toggleMaximize()
      }
    },
    isMaximized: async () => {
      if (!isTauriRuntime()) {
        return false
      }
      return getCurrentWindow().isMaximized()
    },
    onMaximizeChanged: (callback) => {
      if (!isTauriRuntime()) {
        return noopUnsubscribe
      }
      let disposed = false
      let unlisten: (() => void) | null = null
      const win = getCurrentWindow()

      void win
        .onResized(() => {
          if (disposed) {
            return
          }
          void win.isMaximized().then((maximized) => {
            if (!disposed) {
              callback(maximized)
            }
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
    },
    requestClose: () => {
      if (isTauriRuntime()) {
        void getCurrentWindow().close()
      }
    },
    confirmWindowClose: () => {
      if (isTauriRuntime()) {
        void getCurrentWindow().close()
      }
    },
    cancelWindowClose: () => {},
    onWindowCloseRequested: () => noopUnsubscribe
  }
}
