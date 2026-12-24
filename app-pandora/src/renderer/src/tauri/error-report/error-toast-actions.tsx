import { toast } from 'sonner'
import { ErrorReportActions } from './ErrorReportActions'
import type { ErrorReportInput } from './error-report'

function readToastReport(button: HTMLElement): ErrorReportInput {
  const root = button.closest('[data-sonner-toast]')
  const parts = ['[data-title]', '[data-description]'].map(
    (selector) => root?.querySelector(selector)?.textContent?.trim()
  )
  return { source: 'toast', error: parts.filter(Boolean).join('\n') }
}

/** Adds the actions to every error toast; call sites import `toast` straight from sonner. */
export function installErrorToastActions(): () => void {
  const showError = toast.error
  toast.error = (message, data) =>
    showError(message, {
      ...data,
      // An error toast later updated to success keeps this element, so it hides itself.
      cancel: data?.cancel ?? (
        <ErrorReportActions
          iconOnly
          readReport={readToastReport}
          className="hidden in-data-[type=error]:flex"
        />
      )
    })
  return () => {
    toast.error = showError
  }
}
