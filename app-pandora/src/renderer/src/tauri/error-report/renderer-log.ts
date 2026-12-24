import { invoke } from '@tauri-apps/api/core'
import { isTauriRuntime } from '../core/core-client'
import { readAppVersion } from '../api/app-version'

const MAX_UNCAUGHT_ENTRIES = 50
const IGNORED_ERRORS = /^ResizeObserver loop/

/** Appends to a file on this machine; returns false outside the desktop app. */
export async function appendRendererLog(fields: object): Promise<boolean> {
  if (!isTauriRuntime()) {
    return false
  }
  const version = await readAppVersion().catch(() => 'unknown')
  const entry = JSON.stringify(
    { at: new Date().toISOString(), version, userAgent: navigator.userAgent, ...fields },
    null,
    2
  )
  await invoke('log_renderer_error', { entry })
  return true
}

export function installUncaughtErrorLog(): () => void {
  const seen = new Set<string>()
  const record = (source: string, error: unknown): void => {
    const errorMessage = error instanceof Error ? error.message : String(error)
    const key = `${source}:${errorMessage}`
    if (IGNORED_ERRORS.test(errorMessage) || seen.has(key) || seen.size >= MAX_UNCAUGHT_ENTRIES) {
      return
    }
    seen.add(key)
    const errorStack = error instanceof Error ? error.stack : undefined
    appendRendererLog({ source, errorMessage, errorStack }).catch((err: unknown) =>
      console.warn('[renderer-log] write failed', err)
    )
  }
  const onError = (event: ErrorEvent): void => record('window.error', event.error ?? event.message)
  const onRejection = (event: PromiseRejectionEvent): void =>
    record('unhandledrejection', event.reason)
  window.addEventListener('error', onError)
  window.addEventListener('unhandledrejection', onRejection)
  return () => {
    window.removeEventListener('error', onError)
    window.removeEventListener('unhandledrejection', onRejection)
  }
}
