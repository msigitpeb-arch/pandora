import type { Update } from '@tauri-apps/plugin-updater'
import { getReleaseNotesUrlForVersion } from '../../../../../shared/updater/release-channel'
import type { UpdateStatus } from '../../../../../shared/updater/update-status-types'

type StatusListener = (status: UpdateStatus) => void
type ClearDismissalListener = () => void

let currentStatus: UpdateStatus = { state: 'idle' }
let pendingUpdate: Update | null = null
const statusListeners = new Set<StatusListener>()
const clearDismissalListeners = new Set<ClearDismissalListener>()

export function getUpdaterStatus(): UpdateStatus {
  return currentStatus
}

export function setUpdaterStatus(status: UpdateStatus): void {
  currentStatus = status
  for (const listener of statusListeners) {
    listener(status)
  }
}

export function getPendingUpdate(): Update | null {
  return pendingUpdate
}

export function setPendingUpdate(update: Update | null): void {
  pendingUpdate = update
}

export function subscribeUpdaterStatus(listener: StatusListener): () => void {
  statusListeners.add(listener)
  return () => {
    statusListeners.delete(listener)
  }
}

export function subscribeClearDismissal(listener: ClearDismissalListener): () => void {
  clearDismissalListeners.add(listener)
  return () => {
    clearDismissalListeners.delete(listener)
  }
}

export function buildReleaseUrl(version: string): string {
  return getReleaseNotesUrlForVersion(version)
}

export function formatUpdaterError(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

export function resetUpdaterState(): void {
  currentStatus = { state: 'idle' }
  pendingUpdate = null
  statusListeners.clear()
  clearDismissalListeners.clear()
}
