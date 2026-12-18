import { SettingsSwitchRow } from '@/components/settings/form-controls/SettingsFormControls'
import { useTranslate } from '@/i18n/use-translate'
import { isTauriRuntime } from '../core/core-client'
import {
  hasStructuredChatToggle,
  useStructuredChatMode,
  type StructuredChatAgentId
} from './claude-chat-mode'
import { ClaudeChatModeDialog } from './ClaudeChatModeDialog'

export { hasStructuredChatToggle }

const CHAT_MODE_DESCRIPTIONS: Record<StructuredChatAgentId, [string, string]> = {
  claude: [
    'settings.agents.claudeChatModeDescription',
    'Allow Claude to open in structured chat mode (stream-json). Terminal mode stays available.'
  ],
  codex: [
    'settings.agents.codexChatModeDescription',
    'Allow Codex to open in structured chat mode (app-server). Terminal mode stays available.'
  ]
}

function ClaudeChatModeControlInner({
  agentId
}: {
  agentId: StructuredChatAgentId
}): React.JSX.Element {
  const t = useTranslate()
  const { ack, saving, dialogOpen, handleSwitchChange, confirmEnable, cancelEnable } =
    useStructuredChatMode(agentId)
  const label = t('settings.agents.claudeChatMode', 'Chat mode')
  const [descKey, descFallback] = CHAT_MODE_DESCRIPTIONS[agentId]

  return (
    <div className="mt-2 @sm/agent-row:pl-10">
      <SettingsSwitchRow
        label={label}
        description={t(descKey, descFallback)}
        checked={ack}
        onChange={handleSwitchChange}
        disabled={saving}
        ariaLabel={label}
        className="py-1"
      />
      <ClaudeChatModeDialog
        agentId={agentId}
        open={dialogOpen}
        saving={saving}
        onConfirm={confirmEnable}
        onCancel={cancelEnable}
      />
    </div>
  )
}

export function ClaudeChatModeControl({
  agentId = 'claude'
}: {
  agentId?: StructuredChatAgentId
}): React.JSX.Element | null {
  if (!isTauriRuntime()) {
    return null
  }
  return <ClaudeChatModeControlInner agentId={agentId} />
}
