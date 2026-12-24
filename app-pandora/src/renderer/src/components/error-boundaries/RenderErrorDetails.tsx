import { useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { translate } from '@/i18n/i18n'

type Props = {
  message: string
  readDetails: () => string
}

export function RenderErrorDetails({ message, readDetails }: Props): React.JSX.Element {
  const [copied, setCopied] = useState(false)
  const copy = async (): Promise<void> => {
    try {
      await window.api.ui.writeClipboardText(readDetails())
      setCopied(true)
    } catch (error) {
      console.warn('[render-error-details] copy failed', error)
    }
  }
  return (
    <div className="flex max-w-full flex-col items-center gap-1">
      <code className="line-clamp-3 max-w-md text-xs break-words">{message}</code>
      <Button type="button" variant="ghost" size="sm" onClick={() => void copy()}>
        {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
        {copied
          ? translate('components.errorBoundary.copiedDetails', 'Copied')
          : translate('components.errorBoundary.copyDetails', 'Copy error details')}
      </Button>
    </div>
  )
}
