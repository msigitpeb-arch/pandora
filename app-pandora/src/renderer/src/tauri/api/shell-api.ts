import { invoke } from '@tauri-apps/api/core'
import type { ShellApi } from '../../../../preload/api/terminal/shell-api'
import type {
  ShellOpenExternalEditorResult,
  ShellOpenLocalPathResult
} from '../../../../shared/shell/opening/shell-open-types'
import { isTauriRuntime } from '../core/core-client'

function mapOpenPathError(err: unknown): Extract<ShellOpenLocalPathResult, { ok: false }>['reason'] {
  const msg = err instanceof Error ? err.message : String(err)
  if (msg.includes('absolut')) return 'not-absolute'
  if (msg.includes('tidak ditemukan') || msg.includes('not found')) return 'not-found'
  return 'launch-failed'
}

export function createTauriShellApi(): Partial<ShellApi> {
  return {
    openUrl: async (url: string) => {
      if (!isTauriRuntime()) return
      await invoke('open_external_url', { url })
    },
    openPath: async (path: string) => {
      if (!isTauriRuntime()) return
      await invoke('open_path', { path })
    },
    openInFileManager: async (path: string): Promise<ShellOpenLocalPathResult> => {
      if (!isTauriRuntime()) return { ok: false, reason: 'launch-failed' }
      try {
        await invoke('open_path', { path })
        return { ok: true }
      } catch (err: unknown) {
        return { ok: false, reason: mapOpenPathError(err) }
      }
    },
    openInExternalEditor: async (): Promise<ShellOpenExternalEditorResult> => ({
      ok: false,
      reason: 'launch-failed'
    }),
    pickAttachments: async (): Promise<string[]> => {
      if (!isTauriRuntime()) return []
      const res = await invoke<string | string[] | null>('plugin:dialog|open', {
        options: { multiple: true }
      })
      if (Array.isArray(res)) return res
      return res ? [res] : []
    },
    pickDirectory: async ({ defaultPath }): Promise<string | null> => {
      if (!isTauriRuntime()) return null
      const res = await invoke<string | string[] | null>('plugin:dialog|open', {
        options: { directory: true, defaultPath }
      })
      if (Array.isArray(res)) return res[0] ?? null
      return res ?? null
    }
  }
}
