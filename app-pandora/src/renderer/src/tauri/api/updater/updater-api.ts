import { readAppVersion } from '../app-version'
import { relaunch } from '@tauri-apps/plugin-process'
import { check, type DownloadEvent, type Update } from '@tauri-apps/plugin-updater'
import type { PreloadApi } from '../../../../../preload/api-types'
import type { AutomaticUpdateMode } from '../../../../../shared/updater/automatic-update-mode'
import type {
  InstallReadiness,
  QuitAndInstallAdmission,
  UpdateCheckOptions
} from '../../../../../shared/updater/update-status-types'
import {
  buildReleaseUrl,
  formatUpdaterError,
  getPendingUpdate,
  getUpdaterStatus,
  setPendingUpdate,
  setUpdaterStatus,
  subscribeClearDismissal,
  subscribeUpdaterStatus
} from './updater-state'

const LINUX_RELEASES_MESSAGE =
  'Download the new .deb from https://github.com/msigitpeb-arch/pandora/releases and install it with your package manager.'

function computePercent(downloadedBytes: number, contentLength: number | undefined): number {
  if (!contentLength || contentLength <= 0) {
    return 0
  }
  return Math.min(100, Math.max(0, Math.round((downloadedBytes / contentLength) * 100)))
}

async function downloadUpdate(update: Update, automaticDownload: boolean): Promise<void> {
  let contentLength: number | undefined
  let downloadedBytes = 0
  const extra = automaticDownload ? { automaticDownload: true as const } : {}

  const onEvent = (event: DownloadEvent): void => {
    if (event.event === 'Started') {
      contentLength = event.data.contentLength
      setUpdaterStatus({ state: 'downloading', version: update.version, percent: 0, ...extra })
    } else if (event.event === 'Progress') {
      downloadedBytes += event.data.chunkLength
      const percent = computePercent(downloadedBytes, contentLength)
      setUpdaterStatus({ state: 'downloading', version: update.version, percent, ...extra })
    }
  }

  await update.download(onEvent)
  setUpdaterStatus({ state: 'downloaded', version: update.version, ...extra })
}

async function runManualCheck(_options?: UpdateCheckOptions): Promise<void> {
  setUpdaterStatus({ state: 'checking', userInitiated: true })
  try {
    const update = await check()
    setPendingUpdate(update)
    if (!update) {
      setUpdaterStatus({ state: 'not-available', userInitiated: true })
      return
    }
    setUpdaterStatus({
      state: 'available',
      version: update.version,
      releaseUrl: buildReleaseUrl(update.version),
      changelog: null
    })
  } catch (err) {
    setPendingUpdate(null)
    setUpdaterStatus({
      state: 'error',
      message: formatUpdaterError(err),
      userInitiated: true,
      retryable: true
    })
  }
}

async function runManualDownload(): Promise<void> {
  const update = getPendingUpdate()
  if (!update) {
    return
  }
  try {
    await downloadUpdate(update, false)
  } catch (err) {
    setUpdaterStatus({
      state: 'error',
      failurePhase: 'download',
      message: formatUpdaterError(err),
      version: update.version,
      retryable: true,
      userInitiated: true
    })
  }
}

async function runQuitAndInstall(): Promise<QuitAndInstallAdmission> {
  const status = getUpdaterStatus()
  const update = getPendingUpdate()
  if (status.state !== 'downloaded' || !update) {
    return { accepted: false, reason: 'version-mismatch' }
  }
  const extra = status.automaticDownload ? { automaticDownload: true as const } : {}
  setUpdaterStatus({ state: 'downloaded', version: status.version, installing: true, ...extra })
  try {
    await update.install()
    await relaunch()
    return { accepted: true }
  } catch (err) {
    setUpdaterStatus({
      state: 'error',
      failurePhase: 'install',
      message: formatUpdaterError(err),
      version: status.version,
      retryable: true,
      userInitiated: true
    })
    return { accepted: false, reason: 'unsupported-install' }
  }
}

function readInstallReadiness(expectedVersion?: string): InstallReadiness {
  const status = getUpdaterStatus()
  if (status.state === 'downloaded' && (!expectedVersion || status.version === expectedVersion)) {
    return { ok: true }
  }
  return { ok: false, reason: 'version-mismatch' }
}

async function dismissToIdle(): Promise<void> {
  setUpdaterStatus({ state: 'idle' })
}

export async function startAutomaticUpdateCheck(mode: AutomaticUpdateMode): Promise<void> {
  if (mode === 'off') {
    return
  }
  try {
    setUpdaterStatus({ state: 'checking' })
    const update = await check()
    setPendingUpdate(update)
    if (!update) {
      setUpdaterStatus({ state: 'not-available' })
      return
    }
    setUpdaterStatus({
      state: 'available',
      version: update.version,
      releaseUrl: buildReleaseUrl(update.version),
      changelog: null
    })
    if (mode === 'auto') {
      await downloadUpdate(update, true)
    }
  } catch (err) {
    console.warn('[tauri-updater] automatic update check failed', err)
    setPendingUpdate(null)
    setUpdaterStatus({ state: 'idle' })
  }
}

export function createTauriUpdaterApi(): PreloadApi['updater'] {
  return {
    getVersion: () => readAppVersion(),
    getStatus: async () => getUpdaterStatus(),
    check: runManualCheck,
    download: runManualDownload,
    quitAndInstall: runQuitAndInstall,
    getInstallReadiness: async (expectedVersion) => readInstallReadiness(expectedVersion),
    dismissNudge: dismissToIdle,
    dismissAvailableUpdate: dismissToIdle,
    snoozeRequiredUpdate: dismissToIdle,
    getLinuxPackageInstallInstructions: async () => ({
      ok: false as const,
      reason: 'no-package-manager' as const,
      message: LINUX_RELEASES_MESSAGE
    }),
    showLinuxPackage: async () => undefined,
    listBuilds: async (channel) => ({ ok: true as const, channel, builds: [] }),
    onStatus: subscribeUpdaterStatus,
    onClearDismissal: subscribeClearDismissal
  }
}
