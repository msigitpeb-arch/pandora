import { useState } from 'react'
import { Bug, Check, Copy, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { copyErrorReport, openErrorIssue, type ErrorReportInput } from './error-report'

type Props = {
  readReport: (button: HTMLElement) => ErrorReportInput
  iconOnly?: boolean
  className?: string
}

type Outcome = 'idle' | 'copied' | 'copy-failed' | 'report-failed'

export function ErrorReportActions({ readReport, iconOnly, className }: Props): React.JSX.Element {
  const t = useTranslate()
  const [outcome, setOutcome] = useState<Outcome>('idle')
  const run = (action: Promise<void>, done: Outcome, failed: Outcome): void => {
    action.then(
      () => setOutcome(done),
      (error: unknown) => {
        console.warn('[error-report] action failed', error)
        setOutcome(failed)
      }
    )
  }
  const copyLabel = {
    idle: t('components.errorReport.copy', 'Copy error details'),
    copied: t('components.errorReport.copied', 'Copied'),
    'copy-failed': t('components.errorReport.copyFailed', 'Copy failed'),
    'report-failed': t('components.errorReport.copy', 'Copy error details')
  }[outcome]
  const reportLabel =
    outcome === 'report-failed'
      ? t('components.errorReport.reportFailed', 'Could not open browser')
      : t('components.errorReport.report', 'Report issue')
  const CopyIcon = outcome === 'copied' ? Check : outcome === 'copy-failed' ? X : Copy
  const shared = {
    type: 'button',
    variant: 'ghost',
    size: iconOnly ? 'icon-xs' : 'sm'
  } as const
  return (
    <div className={cn('flex shrink-0 items-center gap-1', className)}>
      <Button
        {...shared}
        aria-label={copyLabel}
        title={copyLabel}
        onClick={(event) =>
          run(copyErrorReport(readReport(event.currentTarget)), 'copied', 'copy-failed')
        }
      >
        <CopyIcon className="size-3.5" />
        {iconOnly ? null : copyLabel}
      </Button>
      <Button
        {...shared}
        aria-label={reportLabel}
        title={reportLabel}
        onClick={(event) =>
          run(openErrorIssue(readReport(event.currentTarget)), 'idle', 'report-failed')
        }
      >
        {outcome === 'report-failed' ? <X className="size-3.5" /> : <Bug className="size-3.5" />}
        {iconOnly ? null : reportLabel}
      </Button>
    </div>
  )
}
