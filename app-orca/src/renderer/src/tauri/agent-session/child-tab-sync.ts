import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import { structuredAgentSessionTabId } from '../../../../shared/agent-session/view/chat-pane-address'
import type { Tab } from '../../../../shared/workspace-layout/tab-groups/tab-types'
import { useAppStore } from '../../store/index'
import { toOrcaAgentId } from '../api/tauri-agent-catalog'
import { buildWorktreeId } from '../api/worktree-orch-id'
import { type CoreOrch, normalizePath } from '../api/worktrees-mapping'
import { isTauriRuntime, onCoreEvent } from '../core/core-client'
import { buildOrchMeta, registerSession } from './session-registry'

export type ChildChatTabStore = {
  unifiedTabsByWorktree: Record<string, Tab[] | undefined>
  allWorktrees?: () => Array<{ id: string; repoId: string; path: string }>
  createUnifiedTab: (
    worktreeId: string,
    contentType: 'agent-session',
    init?: {
      id?: string
      entityId?: string
      agentSessionAgent?: TuiAgent
      label?: string
      activate?: boolean
      recordFocus?: boolean
      recordInteraction?: boolean
    }
  ) => Tab
}

function isChildChatOrch(orch: CoreOrch): boolean {
  return (
    orch.parent_id != null &&
    orch.open_in === 'chat' &&
    typeof orch.id === 'number' &&
    orch.id > 0 &&
    typeof orch.project_id === 'number' &&
    orch.project_id > 0 &&
    typeof orch.worktree_path === 'string' &&
    orch.worktree_path.length > 0
  )
}

function resolveWorkspaceWorktreeId(orch: CoreOrch, store: ChildChatTabStore): string {
  const repoId = String(orch.project_id)
  const targetPath = normalizePath(orch.worktree_path)
  const known = store.allWorktrees?.() ?? []
  const matching = known.filter(
    (wt) => wt.repoId === repoId && normalizePath(wt.path) === targetPath
  )
  if (matching.length > 0) {
    const parentSuffix = `#orch-${orch.parent_id}`
    const byParent = matching.find((wt) => wt.id.endsWith(parentSuffix))
    return (byParent ?? matching[0]).id
  }
  return buildWorktreeId(repoId, orch.worktree_path)
}

export function openChildChatTabIfNeeded(orch: CoreOrch, store: ChildChatTabStore): boolean {
  if (!isChildChatOrch(orch)) {
    return false
  }
  const worktreeId = resolveWorkspaceWorktreeId(orch, store)
  const sessionId = String(orch.id)
  const tabId = structuredAgentSessionTabId(sessionId)
  const existing = store.unifiedTabsByWorktree[worktreeId] ?? []
  if (
    existing.some(
      (tab) =>
        tab.contentType === 'agent-session' &&
        (tab.entityId === sessionId || tab.id === sessionId || tab.id === tabId)
    )
  ) {
    return false
  }
  registerSession(orch.id, sessionId, buildOrchMeta(orch))
  const agent = (orch.agent ? toOrcaAgentId(orch.agent) : null) ?? 'claude'
  const title = typeof orch.title === 'string' && orch.title.trim() ? orch.title.trim() : undefined
  store.createUnifiedTab(worktreeId, 'agent-session', {
    id: tabId,
    entityId: sessionId,
    agentSessionAgent: agent,
    ...(title ? { label: title } : {}),
    activate: false,
    recordFocus: false,
    recordInteraction: false
  })
  return true
}

export function installTauriChildChatTabSync(
  getStore: () => ChildChatTabStore = () => useAppStore.getState()
): () => void {
  if (!isTauriRuntime()) {
    return () => {}
  }
  return onCoreEvent<{ orchestrator?: CoreOrch }>('orch_changed', (data) => {
    if (data?.orchestrator) {
      openChildChatTabIfNeeded(data.orchestrator, getStore())
    }
  })
}
