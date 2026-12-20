import { useTranslate } from '@/i18n/use-translate'
import { isTauriRuntime } from '@/tauri/core/core-client'
import { ClaudeChatModeControl } from '@/tauri/agent-session/ClaudeChatModeControl'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { SearchableSetting } from '../section-layout/SearchableSetting'
import { getChatLaunchEntriesByKey } from './chat-launch-search'
import { matchesSettingsSearch } from '../search/settings-search'
import { useAppStore } from '@/store/index'

export function ChatModeSettingsGroup({
  chatUiTitle
}: {
  chatUiTitle: string
}): React.JSX.Element | null {
  const t = useTranslate()
  const query = useAppStore((state) => state.settingsSearchQuery)
  if (!isTauriRuntime()) {
    return null
  }
  const entry = getChatLaunchEntriesByKey(t).chatMode
  if (!matchesSettingsSearch(query, [{ title: chatUiTitle }, entry])) {
    return null
  }
  return (
    <SearchableSetting
      {...entry}
      id={entry.targetSectionId}
      className="max-w-none"
      forceVisible={matchesSettingsSearch(query, [{ title: chatUiTitle }, entry])}
    >
      <SettingsGroup title={entry.title}>
        <ClaudeChatModeControl agentId="claude" />
        <ClaudeChatModeControl agentId="codex" />
      </SettingsGroup>
    </SearchableSetting>
  )
}
