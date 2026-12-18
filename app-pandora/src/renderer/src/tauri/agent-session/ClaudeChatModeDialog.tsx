import { useId, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { DialogCancel } from '@/components/ui/dialog-parts'
import { Label } from '@/components/ui/label'
import { useTranslate } from '@/i18n/use-translate'
import type { StructuredChatAgentId } from './claude-chat-mode'

const DIALOG_COPY: Record<
  StructuredChatAgentId,
  {
    title: [string, string]
    bodyCli: [string, string]
    bodyTerms: [string, string]
    bodyTerminal: [string, string]
    understandRisk: [string, string]
  }
> = {
  claude: {
    title: ['settings.agents.claudeChatDialog.title', 'Enable Claude chat mode?'],
    bodyCli: [
      'settings.agents.claudeChatDialog.bodyCli',
      'Chat mode runs the official claude CLI in structured mode (stream-json) using the login you already have in Claude Code. Pandora never reads, stores, or sends your Claude credentials.'
    ],
    bodyTerms: [
      'settings.agents.claudeChatDialog.bodyTerms',
      "Anthropic's terms may restrict automated or third-party use of Claude subscription accounts. Using structured mode with a subscription could put your account at risk of limits, suspension, or a ban. You are responsible for that choice."
    ],
    bodyTerminal: [
      'settings.agents.claudeChatDialog.bodyTerminal',
      'Terminal mode stays available and is the safest option. You can turn chat mode off at any time.'
    ],
    understandRisk: [
      'settings.agents.claudeChatDialog.understandRisk',
      'I understand the risk to my Claude account'
    ]
  },
  codex: {
    title: ['settings.agents.codexChatDialog.title', 'Enable Codex chat mode?'],
    bodyCli: [
      'settings.agents.codexChatDialog.bodyCli',
      'Chat mode runs the official codex app-server (marked experimental by OpenAI) with your existing Codex login. Pandora never reads, stores, or sends your Codex credentials.'
    ],
    bodyTerms: [
      'settings.agents.codexChatDialog.bodyTerms',
      "OpenAI's terms apply as in the Codex CLI. Commands and file edits still ask for approval unless you enable bypass."
    ],
    bodyTerminal: [
      'settings.agents.codexChatDialog.bodyTerminal',
      'Terminal mode stays the safest default. You can turn chat mode off at any time.'
    ],
    understandRisk: ['settings.agents.codexChatDialog.understandRisk', 'I understand']
  }
}

function ChatModeRiskText({ agentId }: { agentId: StructuredChatAgentId }): React.JSX.Element {
  const t = useTranslate()
  const copy = DIALOG_COPY[agentId]
  return (
    <DialogDescription asChild>
      <div className="space-y-2.5 text-[13px] leading-normal text-muted-foreground">
        <p>{t(...copy.bodyCli)}</p>
        <p>{t(...copy.bodyTerms)}</p>
        <p>{t(...copy.bodyTerminal)}</p>
      </div>
    </DialogDescription>
  )
}

function ChatModeRiskAck({
  agentId,
  understood,
  saving,
  onUnderstoodChange
}: {
  agentId: StructuredChatAgentId
  understood: boolean
  saving: boolean
  onUnderstoodChange: (checked: boolean) => void
}): React.JSX.Element {
  const t = useTranslate()
  const checkboxId = useId()
  return (
    <div className="flex items-start gap-2.5 pt-1">
      <Checkbox
        id={checkboxId}
        checked={understood}
        disabled={saving}
        onCheckedChange={(checked) => onUnderstoodChange(checked === true)}
        className="mt-0.5"
      />
      <Label htmlFor={checkboxId} variant="dialog">
        {t(...DIALOG_COPY[agentId].understandRisk)}
      </Label>
    </div>
  )
}

function ChatModeDialogFooter({
  understood,
  saving,
  onClose,
  onConfirm
}: {
  understood: boolean
  saving: boolean
  onClose: () => void
  onConfirm: () => Promise<void>
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <DialogFooter>
      <DialogCancel onClick={onClose} />
      <Button
        type="button"
        size="sm"
        disabled={!understood || saving}
        onClick={() => void onConfirm()}
      >
        {t('settings.agents.claudeChatDialog.enable', 'Enable chat mode')}
      </Button>
    </DialogFooter>
  )
}

type ClaudeChatModeDialogProps = {
  agentId?: StructuredChatAgentId
  open: boolean
  saving?: boolean
  onConfirm: () => void | Promise<void>
  onCancel: () => void
}

export function ClaudeChatModeDialog({
  agentId = 'claude',
  open,
  saving = false,
  onConfirm,
  onCancel
}: ClaudeChatModeDialogProps): React.JSX.Element {
  const t = useTranslate()
  const [understood, setUnderstood] = useState(false)

  const handleClose = (): void => {
    if (saving) return
    setUnderstood(false)
    onCancel()
  }

  const handleConfirm = async (): Promise<void> => {
    if (!understood || saving) return
    await onConfirm()
    setUnderstood(false)
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && handleClose()}>
      <DialogContent size="form" surface="security" busy={saving} initialFocus="cancel">
        <DialogHeader>
          <DialogTitle>{t(...DIALOG_COPY[agentId].title)}</DialogTitle>
        </DialogHeader>
        <ChatModeRiskText agentId={agentId} />
        <ChatModeRiskAck
          agentId={agentId}
          understood={understood}
          saving={saving}
          onUnderstoodChange={setUnderstood}
        />
        <ChatModeDialogFooter
          understood={understood}
          saving={saving}
          onClose={handleClose}
          onConfirm={handleConfirm}
        />
      </DialogContent>
    </Dialog>
  )
}
