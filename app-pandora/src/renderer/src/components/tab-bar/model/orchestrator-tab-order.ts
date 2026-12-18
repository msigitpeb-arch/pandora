import type { Tab } from '../../../../../shared/workspace-layout/tab-groups/tab-types'
import { isTauriRuntime } from '@/tauri/core/core-client'
import { getOrchestrationSettingsSnapshot } from '@/tauri/orchestration/orchestration-settings'
import type { TabBarItem } from './tab-bar-item-model'

export function moveOrchestratorTabFirst<T>(
  items: readonly T[],
  isChatTab: (item: T) => boolean,
  isOrchestratorTab: (item: T) => boolean
): T[] {
  const chatIndices: number[] = []
  let orchPosInChats = -1

  for (let i = 0; i < items.length; i += 1) {
    if (!isChatTab(items[i])) {
      continue
    }
    if (orchPosInChats === -1 && isOrchestratorTab(items[i])) {
      orchPosInChats = chatIndices.length
    }
    chatIndices.push(i)
  }

  if (orchPosInChats <= 0) {
    return items as T[]
  }

  const next = [...items]
  const orchItem = items[chatIndices[orchPosInChats]!]!
  for (let k = orchPosInChats; k > 0; k -= 1) {
    next[chatIndices[k]!] = items[chatIndices[k - 1]!]!
  }
  next[chatIndices[0]!] = orchItem
  return next
}

export function isOrchestratorChatBarItem(
  item: TabBarItem,
  unifiedTabByVisibleId: ReadonlyMap<string, Tab>
): boolean {
  if (item.type === 'agent-session' && item.data.isOrchestrator === true) {
    return true
  }
  return unifiedTabByVisibleId.get(item.id)?.isOrchestrator === true
}

export function isChatTabBarItem(item: TabBarItem): boolean {
  if (item.type === 'agent-session') {
    return true
  }
  return item.type === 'terminal' && item.data.viewMode === 'chat'
}

export function withOrchestratorChatTabFirst(
  items: TabBarItem[],
  unifiedTabByVisibleId: ReadonlyMap<string, Tab>
): TabBarItem[] {
  if (!isTauriRuntime() || !getOrchestrationSettingsSnapshot().enabled) {
    return items
  }
  return moveOrchestratorTabFirst(
    items,
    isChatTabBarItem,
    (item) => isOrchestratorChatBarItem(item, unifiedTabByVisibleId)
  )
}
