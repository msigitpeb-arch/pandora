import { copyErrorReport, openErrorIssue } from './error-report'
import { appendRendererLog } from './renderer-log'

function actionButton(label: string, action: () => Promise<void>, done: string): HTMLElement {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'rounded-md border border-border px-3 py-1.5 text-sm hover:bg-accent'
  button.textContent = label
  button.onclick = () => {
    action().then(
      () => (button.textContent = done),
      () => (button.textContent = `${label} (failed)`)
    )
  }
  return button
}

/** Plain DOM, because React or the translations may be what failed to start. */
export function showBootFailure(error: unknown): void {
  console.error('[boot] renderer failed to start', error)
  void appendRendererLog({
    source: 'boot',
    errorMessage: String(error),
    errorStack: error instanceof Error ? error.stack : undefined
  }).catch(() => undefined)
  const report = { source: 'boot', error }
  const screen = document.createElement('main')
  screen.className =
    'flex h-dvh flex-col items-center justify-center gap-3 bg-background p-6 text-center text-foreground'
  const title = document.createElement('h1')
  title.className = 'text-sm font-medium'
  title.textContent = 'Pandora could not start.'
  const message = document.createElement('code')
  message.className = 'max-w-md text-xs break-words text-muted-foreground'
  message.textContent = String(error)
  const actions = document.createElement('div')
  actions.className = 'flex gap-2'
  actions.append(
    actionButton('Copy error details', () => copyErrorReport(report), 'Copied'),
    actionButton('Report issue', () => openErrorIssue(report), 'Report issue'),
    actionButton('Reload', async () => window.location.reload(), 'Reload')
  )
  screen.append(title, message, actions)
  document.body.replaceChildren(screen)
}
