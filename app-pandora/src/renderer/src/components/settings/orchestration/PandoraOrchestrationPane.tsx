import { useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { useTranslate } from '@/i18n/use-translate'
import { useOrchestrationSettings } from '@/tauri/orchestration/orchestration-settings'
import { NumberField, SettingsSwitchRow } from '../form-controls/SettingsFormControls'
import { SearchableSetting } from '../section-layout/SearchableSetting'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { useContextualTour } from '../../contextual-tours/use-contextual-tour'

function AutoAllowConfirmDialog({
  open,
  onKeepAsking,
  onRunWithoutAsking
}: {
  open: boolean
  onKeepAsking: () => void
  onRunWithoutAsking: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onKeepAsking()}>
      <DialogContent size="confirm" initialFocus="cancel">
        <DialogHeader>
          <DialogTitle>
            {t('settings.orchestration.autoAllowDialog.title', 'Let sub-agents run without asking?')}
          </DialogTitle>
          <DialogDescription>
            {t(
              'settings.orchestration.autoAllowDialog.description',
              'Without this, each sub-agent pauses to wait for Allow or Deny. Letting them run without asking allows sub-agents to run commands and edit files without prompting you first.'
            )}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" data-dialog-cancel onClick={onKeepAsking}>
            {t('settings.orchestration.autoAllowDialog.keepAsking', 'Keep asking')}
          </Button>
          <Button onClick={onRunWithoutAsking}>
            {t('settings.orchestration.autoAllowDialog.runWithoutAsking', 'Run without asking')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function PandoraOrchestrationPane(): React.JSX.Element {
  const t = useTranslate()
  useContextualTour('orchestration-setup', true)
  const {
    enabled,
    maxWorkers,
    autoAllowSubagents,
    setEnabled,
    setMaxWorkers,
    setAutoAllowSubagents
  } = useOrchestrationSettings()
  const [confirmOpen, setConfirmOpen] = useState(false)
  const title = t('settings.orchestration.title', 'Orchestrator mode')
  const description = t(
    'settings.orchestration.description',
    'Let one chat in each workspace plan the work and start sub-agents in that workspace. Sub-agents use the permissions you set in Settings > Agents. Agents run on your own subscriptions, so this uses your usage.'
  )
  const autoAllowLabel = t(
    'settings.orchestration.autoAllow.label',
    'Sub-agents run without asking'
  )

  return (
    <SearchableSetting title={title} description={description} forceVisible className="space-y-6">
      <SettingsGroup>
        <SettingsSwitchRow
          label={title}
          description={description}
          checked={enabled}
          ariaLabel={title}
          tourTarget="orchestration-mode"
          onChange={(next) => {
            void setEnabled(next)
            if (next && !enabled && !autoAllowSubagents) {
              setConfirmOpen(true)
            }
          }}
        />
        <NumberField
          label={t('settings.orchestration.maxWorkers.label', 'Sub-agents at once')}
          value={maxWorkers}
          min={1}
          max={5}
          integer
          disabled={!enabled}
          tourTarget="orchestration-max-workers"
          onChange={(next) => {
            void setMaxWorkers(next)
          }}
        />
        <SettingsSwitchRow
          label={autoAllowLabel}
          description={t(
            'settings.orchestration.autoAllow.description',
            'Sub-agents can run commands and edit files without asking you first. Turn this on only for projects you trust.'
          )}
          checked={autoAllowSubagents}
          ariaLabel={autoAllowLabel}
          disabled={!enabled}
          tourTarget="orchestration-auto-allow"
          onChange={(next) => {
            void setAutoAllowSubagents(next)
          }}
        />
      </SettingsGroup>
      <AutoAllowConfirmDialog
        open={confirmOpen}
        onKeepAsking={() => setConfirmOpen(false)}
        onRunWithoutAsking={() => {
          setConfirmOpen(false)
          void setAutoAllowSubagents(true)
        }}
      />
    </SearchableSetting>
  )
}
