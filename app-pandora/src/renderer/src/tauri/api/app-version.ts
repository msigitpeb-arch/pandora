import { getVersion } from '@tauri-apps/api/app'
import { isTauriRuntime } from '../core/core-client'

export function readAppVersion(): Promise<string> {
  if (!isTauriRuntime()) {
    return Promise.resolve('0.0.0-dev')
  }
  return getVersion()
}
