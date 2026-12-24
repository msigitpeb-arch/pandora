import { invoke } from '@tauri-apps/api/core'
import type { PreloadApi } from '../../../../preload/api-types'
import type {
  ReactErrorBoundaryReportArgs,
  ReactErrorBoundaryReportResult
} from '../../../../shared/crash-reporting/crash-reporting'
import { isTauriRuntime } from '../core/core-client'
import { readAppVersion } from './app-version'

const CRASH_REPORTS_DISABLED_MSG = 'Pelaporan crash dinonaktifkan di Pandora.'
const FEEDBACK_DISABLED_MSG = 'Pengiriman umpan balik dinonaktifkan di Pandora.'

async function logRendererError(
  args: ReactErrorBoundaryReportArgs
): Promise<ReactErrorBoundaryReportResult> {
  if (!isTauriRuntime()) {
    return { ok: false, error: CRASH_REPORTS_DISABLED_MSG }
  }
  const version = await readAppVersion().catch(() => 'unknown')
  const entry = JSON.stringify(
    { at: new Date().toISOString(), version, userAgent: navigator.userAgent, ...args },
    null,
    2
  )
  await invoke('log_renderer_error', { entry })
  return { ok: true, report: null, deduped: false }
}

function createCrashReportsDisabledStub(): PreloadApi['crashReports'] {
  return {
    getLatestPending: async () => null,
    getLatestReport: async () => null,
    dismiss: async () => null,
    recordRendererError: logRendererError,
    recordBreadcrumb: () => {},
    submit: async () => ({ ok: false, status: null, error: CRASH_REPORTS_DISABLED_MSG }),
    copyLatestDiagnostics: async () => ({ ok: false, error: CRASH_REPORTS_DISABLED_MSG }),
    readHeapStatistics: () => null,
    readProcessMemory: async () => null
  }
}

function createDiagnosticsDisabledStub(): PreloadApi['diagnostics'] {
  return {
    getStatus: async () => ({
      localFileEnabled: false,
      bundleEnabled: false,
      traceFilePath: '',
      traceFamilySize: 0,
      disabledReason: 'orca_diagnostics_disabled'
    }),
    collectBundle: async () => ({ bundleSubmissionId: '', bytes: 0, spanCount: 0 }),
    openBundlePreview: async () => undefined,
    discardBundlePreview: async () => undefined,
    uploadBundle: async () => ({ canceled: true }),
    deleteBundle: async () => undefined,
    readFrameWindowState: async () => ({
      readAt: 0,
      window: null,
      gpu: { infoUpdates: 0, lastInfoUpdateAt: null, crashes: 0, lastCrashAt: null }
    })
  }
}

export function createTauriDiagnosticsApi(): Pick<
  PreloadApi,
  | 'crashReports'
  | 'diagnostics'
  | 'feedback'
  | 'telemetryTrack'
  | 'telemetrySetOptIn'
  | 'telemetryGetConsentState'
  | 'telemetryAssignBrowserExtensionsBanner'
  | 'telemetryAcknowledgeBanner'
> {
  return {
    crashReports: createCrashReportsDisabledStub(),
    diagnostics: createDiagnosticsDisabledStub(),
    feedback: {
      submit: async () => ({ ok: false, status: null, error: FEEDBACK_DISABLED_MSG })
    },
    telemetryTrack: async () => false,
    telemetrySetOptIn: async () => undefined,
    telemetryGetConsentState: async () => ({ effective: 'disabled', reason: 'orca_disabled' }),
    telemetryAssignBrowserExtensionsBanner: async () => ({ status: 'not_enrolled' }),
    telemetryAcknowledgeBanner: async () => undefined
  }
}
