import { useEffect, useRef, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { Trans } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { i18n } from '@/i18n/i18n'
import { useTranslate } from '@/i18n/use-translate'
import { agentSignInCommand } from './agent-sign-in-hint'

type AgentSignInNoticeProps = { agentId: string; agentLabel: string }

function CopyCommandButton({ command }: { command: string }): React.JSX.Element {
  const t = useTranslate()
  const [copied, setCopied] = useState(false)
  const timerRef = useRef<number | null>(null)
  useEffect(() => {
    setCopied(false)
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    }
  }, [command])

  const handleCopy = async (): Promise<void> => {
    try {
      await window.api.ui.writeClipboardText(command)
      setCopied(true)
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
      timerRef.current = window.setTimeout(() => setCopied(false), 1500)
    } catch {
      // Clipboard write unavailable or rejected.
    }
  }

  return (
    <Button type="button" variant="outline" size="xs" className="shrink-0" onClick={handleCopy}>
      {copied ? <Check className="size-3" /> : <Copy className="size-3" />}
      {copied ? t('components.onboarding.signIn.copied', 'Copied') : t('components.onboarding.signIn.copy', 'Copy')}
    </Button>
  )
}

export function AgentSignInNotice({
  agentId,
  agentLabel
}: AgentSignInNoticeProps): React.JSX.Element {
  const t = useTranslate()
  const command = agentSignInCommand(agentId)

  return (
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-lg border border-border px-4 py-2.5 text-xs text-muted-foreground">
      <span className="min-w-0 flex-1">
        {command ? (
          <Trans
            i18n={i18n}
            defaults={t(
              'components.onboarding.signIn.withCommand',
              'Sign in to {{agent}} yourself: open a terminal and run <code>{{command}}</code>. Pandora never signs in for you and never reads your login.',
              { agent: agentLabel, command }
            )}
            components={{
              code: <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px] text-foreground" />
            }}
          />
        ) : (
          t(
            'components.onboarding.signIn.withoutCommand',
            'Sign in to {{agent}} in its own CLI before you start. Pandora never signs in for you.',
            { agent: agentLabel }
          )
        )}
      </span>
      {command ? <CopyCommandButton command={command} /> : null}
    </div>
  )
}
