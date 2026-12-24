import { ErrorReportActions } from '@/tauri/error-report/ErrorReportActions'

type Props = {
  source: string
  error: Error
  readComponentStack: () => string | null
}

export function RenderErrorDetails({
  source,
  error,
  readComponentStack
}: Props): React.JSX.Element {
  return (
    <div className="flex max-w-full flex-col items-center gap-1">
      <code className="line-clamp-3 max-w-md text-xs break-words">{error.message}</code>
      <ErrorReportActions
        className="flex-wrap justify-center"
        readReport={() => ({ source, error, componentStack: readComponentStack() })}
      />
    </div>
  )
}
