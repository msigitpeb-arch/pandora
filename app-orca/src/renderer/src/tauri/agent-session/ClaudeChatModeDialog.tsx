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

function ClaudeChatModeRiskText(): React.JSX.Element {
  const t = useTranslate()
  return (
    <DialogDescription asChild>
      <div className="space-y-2.5 text-[13px] leading-normal text-muted-foreground">
        <p>
          {t(
            'settings.agents.claudeChatDialog.bodyCli',
            'Chat mode runs the official claude CLI in structured mode (stream-json) using the login you already have in Claude Code. Pandora never reads, stores, or sends your Claude credentials.'
          )}
        </p>
        <p>
          {t(
            'settings.agents.claudeChatDialog.bodyTerms',
            "Anthropic's terms may restrict automated or third-party use of Claude subscription accounts. Using structured mode with a subscription could put your account at risk of limits, suspension, or a ban. You are responsible for that choice."
          )}
        </p>
        <p>
          {t(
            'settings.agents.claudeChatDialog.bodyTerminal',
            'Terminal mode stays available and is the safest option. You can turn chat mode off at any time.'
          )}
        </p>
      </div>
    </DialogDescription>
  )
}

function ClaudeChatModeRiskAck({
  understood,
  saving,
  onUnderstoodChange
}: {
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
        {t(
          'settings.agents.claudeChatDialog.understandRisk',
          'I understand the risk to my Claude account'
        )}
      </Label>
    </div>
  )
}

export function ClaudeChatModeDialog({
  open,
  saving = false,
  onConfirm,
  onCancel
}: {
  open: boolean
  saving?: boolean
  onConfirm: () => void | Promise<void>
  onCancel: () => void
}): React.JSX.Element {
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
          <DialogTitle>
            {t('settings.agents.claudeChatDialog.title', 'Enable Claude chat mode?')}
          </DialogTitle>
        </DialogHeader>
        <ClaudeChatModeRiskText />
        <ClaudeChatModeRiskAck
          understood={understood}
          saving={saving}
          onUnderstoodChange={setUnderstood}
        />
        <DialogFooter>
          <DialogCancel onClick={handleClose} />
          <Button
            type="button"
            size="sm"
            disabled={!understood || saving}
            onClick={() => void handleConfirm()}
          >
            {t('settings.agents.claudeChatDialog.enable', 'Enable chat mode')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
