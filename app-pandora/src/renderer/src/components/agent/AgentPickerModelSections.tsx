import { CommandGroup } from '@/components/ui/command'
import { useTranslate } from '@/i18n/use-translate'
import type { AgentPickerEntry } from '../../../../shared/agent-launch/picker/agent-launch-picker'
import type { AgentPickerEdit } from '../../../../shared/agent-launch/picker/agent-launch-picker-edits'
import { AgentLaunchTextModelDefault } from './AgentLaunchTextModelDefault'
import { AgentPickerLegacyModelsToggle } from './AgentPickerLegacyModelsToggle'
import { AgentPickerModelRow } from './AgentPickerModelRow'
import { groupModelsByFamily } from './agent-picker-model-families'
import type { agentLaunchSetupModelRows } from './agent-launch-setup-option-rows'

type ModelRows = ReturnType<typeof agentLaunchSetupModelRows>
type ModelRow = ModelRows['rows'][number]

export type AgentPickerModelSectionsProps = {
  entry: AgentPickerEntry
  modelRows: ModelRows
  currentModel: string | undefined
  modelInArguments: boolean
  modelQuery: string
  browsing: boolean
  modelDisabled: boolean
  disabled?: boolean
  showAgentDefault: boolean
  legacyExpanded: boolean
  onToggleLegacy: () => void
  onPickModel: (edit: AgentPickerEdit) => void
}

/** Renders model rows grouped by family alongside default and legacy CommandGroups. */
export function AgentPickerModelSections({
  entry,
  modelRows,
  currentModel,
  modelInArguments,
  modelQuery,
  browsing,
  modelDisabled,
  disabled,
  showAgentDefault,
  legacyExpanded,
  onToggleLegacy,
  onPickModel
}: AgentPickerModelSectionsProps) {
  const t = useTranslate()
  const sections = groupModelsByFamily(modelRows.rows)
  const hasDefaults = Boolean(entry.textGeneration) || showAgentDefault

  const renderRow = (model: ModelRow) => {
    const current =
      !browsing && (model.unlisted || (currentModel === model.id && !modelInArguments))
    const unavailable = Boolean(model.unavailableReason)
    return (
      <AgentPickerModelRow
        key={model.id}
        value={model.id}
        label={model.label}
        detail={model.unavailableReason ?? modelRows.details.get(model.id)}
        legacy={Boolean(modelQuery.trim() && model.legacy)}
        current={current}
        disabled={modelDisabled || unavailable}
        onSelect={() => {
          if (unavailable) return
          ;(!browsing && model.unlisted) || onPickModel({ kind: 'choice', patch: { model: model.id } })
        }}
      />
    )
  }

  return (
    <>
      {hasDefaults ? (
        <CommandGroup>
          <AgentLaunchTextModelDefault
            entry={entry}
            disabled={modelDisabled}
            modelInArguments={modelInArguments}
            onSelect={onPickModel}
          />
          {showAgentDefault ? (
            <AgentPickerModelRow
              value={`${entry.agent}-default`}
              label={t('agentPicker.useAgentDefault', '{{agent}} default', {
                agent: entry.label
              })}
              current={!browsing && !currentModel}
              disabled={modelDisabled}
              onSelect={() => onPickModel({ kind: 'choice', patch: {} })}
            />
          ) : null}
        </CommandGroup>
      ) : null}
      {sections.map((section, index) => (
        <CommandGroup
          key={section.family ? `family-${section.family}` : `ungrouped-${index}`}
          heading={section.family}
        >
          {section.rows.map(renderRow)}
        </CommandGroup>
      ))}
      {modelRows.legacyRows.length > 0 || modelRows.legacyCount > 0 ? (
        <CommandGroup>
          {modelRows.legacyRows.map(renderRow)}
          <AgentPickerLegacyModelsToggle
            total={modelRows.legacyCount}
            expanded={legacyExpanded}
            disabled={disabled}
            selection="palette"
            onToggle={onToggleLegacy}
          />
        </CommandGroup>
      ) : null}
    </>
  )
}
