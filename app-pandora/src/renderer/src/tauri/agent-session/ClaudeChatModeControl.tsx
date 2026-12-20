import { SettingsSwitchRow } from '@/components/settings/form-controls/SettingsFormControls'
import { useTranslate } from '@/i18n/use-translate'
import { isTauriRuntime } from '../core/core-client'
import {
  hasStructuredChatToggle,
  useStructuredChatMode,
  type StructuredChatAgentId
} from './claude-chat-mode'

export { hasStructuredChatToggle }

const CHAT_MODE_COPY: Record<
  StructuredChatAgentId,
  { label: [string, string]; description: [string, string] }
> = {
  claude: {
    label: ['settings.chat.chatMode.claudeLabel', 'Claude'],
    description: [
      'settings.chat.chatMode.claudeDescription',
      'Run Claude in the chat view. Uses the official claude CLI you are signed in to.'
    ]
  },
  codex: {
    label: ['settings.chat.chatMode.codexLabel', 'Codex'],
    description: [
      'settings.chat.chatMode.codexDescription',
      'Run Codex in the chat view. Uses the official codex CLI you are signed in to.'
    ]
  }
}

function ClaudeChatModeControlInner({
  agentId
}: {
  agentId: StructuredChatAgentId
}): React.JSX.Element {
  const t = useTranslate()
  const { ack, saving, handleSwitchChange } = useStructuredChatMode(agentId)
  const copy = CHAT_MODE_COPY[agentId]
  const label = t(...copy.label)

  return (
    <SettingsSwitchRow
      label={label}
      description={t(...copy.description)}
      checked={ack}
      onChange={handleSwitchChange}
      disabled={saving}
      ariaLabel={label}
    />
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
