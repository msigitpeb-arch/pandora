import { useTranslate } from '@/i18n/use-translate'
import { useOrchestrationSettings } from '@/tauri/orchestration/orchestration-settings'
import { NumberField, SettingsSwitchRow } from '../form-controls/SettingsFormControls'
import { SearchableSetting } from '../section-layout/SearchableSetting'
import { SettingsGroup } from '../section-layout/SettingsGroup'

export function PandoraOrchestrationPane(): React.JSX.Element {
  const t = useTranslate()
  const { enabled, maxWorkers, setEnabled, setMaxWorkers } = useOrchestrationSettings()
  const title = t('settings.orchestration.title', 'Orchestrator mode')
  const description = t(
    'settings.orchestration.description',
    'Let one chat in each workspace plan the work and start sub-agents in that workspace. Sub-agents use the permissions you set in Settings > Agents. Agents run on your own subscriptions, so this uses your usage.'
  )

  return (
    <SearchableSetting title={title} description={description} forceVisible className="space-y-6">
      <SettingsGroup>
        <SettingsSwitchRow
          label={title}
          description={description}
          checked={enabled}
          ariaLabel={title}
          onChange={(next) => {
            void setEnabled(next)
          }}
        />
        <NumberField
          label={t('settings.orchestration.maxWorkers.label', 'Sub-agents at once')}
          value={maxWorkers}
          min={1}
          max={5}
          integer
          disabled={!enabled}
          onChange={(next) => {
            void setMaxWorkers(next)
          }}
        />
      </SettingsGroup>
    </SearchableSetting>
  )
}
