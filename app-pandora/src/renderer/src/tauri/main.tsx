import '../assets/renderer.css'

import { StrictMode, Suspense } from 'react'
import { useTranslation } from 'react-i18next'
import { lazyWithRetry as lazy } from '@/app-shell/startup/lazy-with-retry'
import { useTranslate } from '@/i18n/use-translate'
import { applyDocumentTheme } from '../app-shell/appearance/document-theme'
import { getOrCreateRendererRoot } from '../app-shell/startup/react-renderer-root'
import { RecoverableRenderErrorBoundary } from '../components/error-boundaries/RecoverableRenderErrorBoundary'
import { I18nProvider } from '../i18n/I18nProvider'
import { installOsFileDropCancellationGuard } from '../lib/files/drop/os-file-drop-cancellation-guard'
import { installAppKeyboardRouter } from '../lib/keyboard/app-keyboard-router'
import { installBodyOverlayAttributes } from '../lib/overlay-interaction/body-overlay-attributes'
import { installPandoraI18nBrand } from './brand/i18n-brand'
import { installTauriChildChatTabSync } from './agent-session/child-tab-sync'
import { normalizeAutomaticUpdateMode } from '../../../shared/updater/automatic-update-mode'
import { hydrateTauriPersistence } from './api/settings-api'
import { startAutomaticUpdateCheck } from './api/updater-api'
import { isTauriRuntime } from './core/core-client'
import { showBootFailure } from './error-report/boot-failure-screen'
import { primeErrorReportVersion } from './error-report/error-report'
import { installErrorToastActions } from './error-report/error-toast-actions'
import { installUncaughtErrorLog } from './error-report/renderer-log'
import { installTauriSettingsShortcut } from './settings-shortcut'
import { installTauriPreloadApi } from './tauri-preload-api'
import { installTauriWindowDrag } from './window-drag'

installTauriPreloadApi()
installPandoraI18nBrand()
void primeErrorReportVersion()
const disposeUncaughtErrorLog = installUncaughtErrorLog()
import.meta.hot?.dispose(disposeUncaughtErrorLog)
const disposeErrorToastActions = installErrorToastActions()
import.meta.hot?.dispose(disposeErrorToastActions)

const disposeOsFileDropGuard = installOsFileDropCancellationGuard()
import.meta.hot?.dispose(disposeOsFileDropGuard)
const disposeBodyOverlayAttributes = installBodyOverlayAttributes()
import.meta.hot?.dispose(disposeBodyOverlayAttributes)
const disposeWindowDrag = installTauriWindowDrag()
import.meta.hot?.dispose(disposeWindowDrag)
const disposeSettingsShortcut = installTauriSettingsShortcut()
import.meta.hot?.dispose(disposeSettingsShortcut)
const disposeChildChatTabSync = installTauriChildChatTabSync()
import.meta.hot?.dispose(disposeChildChatTabSync)
installAppKeyboardRouter()
applyDocumentTheme('dark', { disableTransitions: false })

const App = lazy(() => import('../App'))

function TauriRoot(): React.JSX.Element {
  const t = useTranslate()
  useTranslation()
  return (
    <RecoverableRenderErrorBoundary
      boundaryId="app.root"
      surface="app-root"
      title={t('app.recoverableError.rootTitle', 'Pandora hit a renderer error.')}
      description={t(
        'app.recoverableError.rootDescription',
        'The app shell could not finish rendering. Retry to remount it, or relaunch Pandora if the error persists.'
      )}
    >
      <Suspense fallback={<div className="min-h-dvh bg-background" />}>
        <App />
      </Suspense>
    </RecoverableRenderErrorBoundary>
  )
}

async function bootRenderer(): Promise<void> {
  await hydrateTauriPersistence().catch(() => undefined)
  if (!import.meta.env.DEV && isTauriRuntime()) {
    const settings = window.api.settings.getSync()
    void startAutomaticUpdateCheck(
      normalizeAutomaticUpdateMode(settings?.automaticUpdateMode, settings?.automaticUpdates)
    )
  }
  const rootElement = document.getElementById('root')
  if (!rootElement) {
    throw new Error('Renderer root element not found.')
  }

  getOrCreateRendererRoot(rootElement, import.meta.hot?.data).render(
    <StrictMode>
      <I18nProvider>
        <TauriRoot />
      </I18nProvider>
    </StrictMode>
  )

  void import('../lib/pane-manager/terminal-rendering/pane-webgl-renderer').then(
    ({ primeTerminalWebglAddon }) => primeTerminalWebglAddon()
  )
}

bootRenderer().catch(showBootFailure)
