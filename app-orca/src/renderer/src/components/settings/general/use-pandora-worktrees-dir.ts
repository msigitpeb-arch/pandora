import { useEffect, useState } from 'react'
import { coreCall, isTauriRuntime } from '@/tauri/core/core-client'

type CoreStatusResult = {
  data_dir?: string
}

export function formatPandoraWorktreesDir(dataDir: string): string {
  const separator = dataDir.includes('\\') ? '\\' : '/'
  const trimmed = dataDir.replace(/[\\/]+$/, '')
  return `${trimmed}${separator}worktrees`
}

export function usePandoraWorktreesDir(): string | undefined {
  const tauri = isTauriRuntime()
  const [worktreesDir, setWorktreesDir] = useState<string | undefined>(undefined)

  useEffect(() => {
    if (!tauri) {
      return
    }
    let cancelled = false
    void coreCall<CoreStatusResult>('status', {})
      .then((res) => {
        if (cancelled || typeof res?.data_dir !== 'string' || !res.data_dir) {
          return
        }
        setWorktreesDir(formatPandoraWorktreesDir(res.data_dir))
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [tauri])

  return tauri ? worktreesDir : undefined
}
