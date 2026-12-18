import { useId } from 'react'
import { Checkbox } from '@/components/ui/checkbox'
import { useTranslate } from '@/i18n/use-translate'
import { isTauriRuntime } from '@/tauri/core/core-client'
import { useOrchestrationSettings } from '@/tauri/orchestration/orchestration-settings'

const PROPERTY_ROW_CLASS =
  'grid min-h-[38px] grid-cols-[76px_minmax(0,1fr)] items-start gap-2 border-b border-border py-2 @[380px]:grid-cols-[96px_minmax(0,1fr)] @[380px]:gap-2.5'
const PROPERTY_KEY_CLASS = 'truncate pt-0.5 text-xs font-medium text-muted-foreground'

type ComposerOrchestratorRowProps = {
  checked?: boolean
  onCheckedChange?: (checked: boolean) => void
}

export function ComposerOrchestratorRow({
  checked = true,
  onCheckedChange
}: ComposerOrchestratorRowProps): React.JSX.Element | null {
  const t = useTranslate()
  const checkboxId = useId()
  const { enabled } = useOrchestrationSettings()

  if (!isTauriRuntime() || !enabled) {
    return null
  }

  const label = t('composer.orchestrator.label', 'Orchestrator')
  const description = t(
    'composer.orchestrator.description',
    'This chat plans the work and can start sub-agents in this workspace.'
  )

  return (
    <div className={PROPERTY_ROW_CLASS}>
      <label htmlFor={checkboxId} className={PROPERTY_KEY_CLASS}>
        {label}
      </label>
      <div className="flex min-w-0 items-start gap-2">
        <Checkbox
          id={checkboxId}
          checked={checked}
          onCheckedChange={(next) => onCheckedChange?.(next === true)}
          aria-label={label}
          className="mt-0.5"
        />
        <label htmlFor={checkboxId} className="cursor-pointer text-xs leading-snug text-muted-foreground">
          {description}
        </label>
      </div>
    </div>
  )
}
