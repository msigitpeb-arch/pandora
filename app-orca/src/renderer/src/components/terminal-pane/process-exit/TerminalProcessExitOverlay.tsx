import { RotateCw, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import type { PaneProcessExit } from './pane-process-exit'

export function TerminalProcessExitOverlay({
  processExit,
  onRestart,
  onClose
}: {
  processExit: PaneProcessExit
  onRestart: () => void
  onClose: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const capacityError = processExit.reason === 'git-bash-console-capacity'
  const coreRestart = processExit.reason === 'core-restart'
  const title = capacityError
    ? t(
        'auto.components.terminal.pane.TerminalProcessExitOverlay.capacityTitle',
        'Git Bash console limit reached'
      )
    : coreRestart
      ? t(
          'auto.components.terminal.pane.TerminalProcessExitOverlay.coreRestartTitle',
          'Core restarted'
        )
      : t('auto.components.terminal.pane.TerminalProcessExitOverlay.failedTitle', 'Terminal exited')
  const detail = capacityError
    ? t(
        'auto.components.terminal.pane.TerminalProcessExitOverlay.capacityDetail',
        'Git Bash reached its 128-console limit. Close unused Git Bash terminals, then restart this terminal.'
      )
    : coreRestart
      ? t(
          'auto.components.terminal.pane.TerminalProcessExitOverlay.coreRestartDetail',
          'Agent session could not be resumed automatically after core restart. Restart to launch a fresh session.'
        )
      : t(
          'auto.components.terminal.pane.TerminalProcessExitOverlay.failedDetail',
          'The shell process ended with exit code {{code}}. Its output is preserved.'
        ).replace('{{code}}', String(processExit.exitCode))

  return (
    <div className="pointer-events-none absolute inset-0 z-40 flex items-end justify-center p-4">
      <div
        role="alert"
        className="pointer-events-auto flex w-full max-w-md flex-col gap-3 rounded-lg border border-border bg-card p-4 text-card-foreground shadow-xs"
      >
        <div className="space-y-1">
          <div className="text-sm font-medium text-foreground">{title}</div>
          <div className="text-xs text-muted-foreground">{detail}</div>
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={onClose}>
            <X />
            {t('auto.components.terminal.pane.TerminalProcessExitOverlay.close', 'Close')}
          </Button>
          <Button type="button" size="sm" onClick={onRestart}>
            <RotateCw />
            {t('auto.components.terminal.pane.TerminalProcessExitOverlay.restart', 'Restart')}
          </Button>
        </div>
      </div>
    </div>
  )
}
