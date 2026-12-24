import { useTranslate } from '@/i18n/use-translate'
import { openErrorIssue } from '@/tauri/error-report/error-report'
import { isPandoraTauriRuntime } from '@/tauri/feature-availability'

export function TerminalErrorIssueLink({ errorText }: { errorText: string }): React.JSX.Element {
  const t = useTranslate()
  const label = t('auto.components.terminal.pane.TerminalErrorToast.a7e2fd2699', 'file an issue')

  if (isPandoraTauriRuntime()) {
    return (
      <button
        type="button"
        className="underline underline-offset-2"
        onClick={() => {
          void openErrorIssue({ source: 'terminal', error: errorText }).catch((err: unknown) => {
            console.error('[terminal-error-toast] openErrorIssue failed', err)
          })
        }}
      >
        {label}
      </button>
    )
  }

  return (
    <a href="https://github.com/stablyai/orca/issues" className="underline underline-offset-2">
      {label}
    </a>
  )
}
