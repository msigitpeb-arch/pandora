import { SettingsSwitchRow } from '@/components/settings/form-controls/SettingsFormControls'
import { useTranslate } from '@/i18n/use-translate'
import { isTauriRuntime } from '../core/core-client'
import { useClaudeChatMode } from './claude-chat-mode'
import { ClaudeChatModeDialog } from './ClaudeChatModeDialog'

function ClaudeChatModeControlInner(): React.JSX.Element {
  const t = useTranslate()
  const { ack, saving, dialogOpen, handleSwitchChange, confirmEnable, cancelEnable } =
    useClaudeChatMode()
  const label = t('settings.agents.claudeChatMode', 'Chat mode')

  return (
    <div className="mt-2 @sm/agent-row:pl-10">
      <SettingsSwitchRow
        label={label}
        description={t(
          'settings.agents.claudeChatModeDescription',
          'Allow Claude to open in structured chat mode (stream-json). Terminal mode stays available.'
        )}
        checked={ack}
        onChange={handleSwitchChange}
        disabled={saving}
        ariaLabel={label}
        className="py-1"
      />
      <ClaudeChatModeDialog
        open={dialogOpen}
        saving={saving}
        onConfirm={confirmEnable}
        onCancel={cancelEnable}
      />
    </div>
  )
}

export function ClaudeChatModeControl(): React.JSX.Element | null {
  if (!isTauriRuntime()) {
    return null
  }
  return <ClaudeChatModeControlInner />
}
