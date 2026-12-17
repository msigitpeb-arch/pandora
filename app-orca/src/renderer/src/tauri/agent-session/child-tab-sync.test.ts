import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Tab } from '../../../../shared/workspace-layout/tab-groups/tab-types'
import { structuredAgentSessionTabId } from '../../../../shared/agent-session/view/chat-pane-address'

type EventHandler = (data: Record<string, unknown>) => void

const mockState = vi.hoisted(() => {
  const listeners = new Map<string, Set<EventHandler>>()
  return {
    tauri: true,
    listeners,
    emit(topic: string, data: Record<string, unknown>): void {
      for (const cb of listeners.get(topic) ?? []) {
        cb(data)
      }
    },
    onCoreEvent: vi.fn((topic: string, cb: EventHandler) => {
      let set = listeners.get(topic)
      if (!set) {
        set = new Set()
        listeners.set(topic, set)
      }
      set.add(cb)
      return () => {
        listeners.get(topic)?.delete(cb)
      }
    })
  }
})

vi.mock('../core/core-client', () => ({
  isTauriRuntime: () => mockState.tauri,
  coreCall: vi.fn(),
  onCoreEvent: (topic: string, cb: EventHandler) => mockState.onCoreEvent(topic, cb)
}))

import { resetAgentSessionRegistryForTests } from './session-registry'
import {
  installTauriChildChatTabSync,
  openChildChatTabIfNeeded,
  type ChildChatTabStore
} from './child-tab-sync'

function makeMockStore(worktrees: Array<{ id: string; repoId: string; path: string }> = []): {
  store: ChildChatTabStore
  createUnifiedTab: ReturnType<typeof vi.fn>
} {
  const unifiedTabsByWorktree: Record<string, Tab[]> = {}
  const createUnifiedTab = vi.fn(
    (
      worktreeId: string,
      contentType: 'agent-session',
      init?: {
        id?: string
        entityId?: string
        agentSessionAgent?: string
        label?: string
      }
    ): Tab => {
      const tab = {
        id: init?.id ?? 'tab',
        entityId: init?.entityId ?? 'entity',
        groupId: 'g1',
        worktreeId,
        contentType,
        label: init?.label ?? 'Sub-agent',
        customLabel: null,
        color: null,
        sortOrder: 0,
        createdAt: 1
      } as Tab
      unifiedTabsByWorktree[worktreeId] = [...(unifiedTabsByWorktree[worktreeId] ?? []), tab]
      return tab
    }
  )
  return {
    store: {
      unifiedTabsByWorktree,
      allWorktrees: () => worktrees,
      createUnifiedTab
    },
    createUnifiedTab
  }
}

describe('child-tab-sync', () => {
  beforeEach(() => {
    mockState.tauri = true
    mockState.listeners.clear()
    mockState.onCoreEvent.mockClear()
    resetAgentSessionRegistryForTests()
  })

  it('opens a new child chat as an unfocused agent-session tab in the workspace', () => {
    const worktreeId = '1::D:/repo/.wt/feat'
    const { store, createUnifiedTab } = makeMockStore([
      { id: worktreeId, repoId: '1', path: 'D:/repo/.wt/feat' }
    ])

    const opened = openChildChatTabIfNeeded(
      {
        id: 42,
        project_id: 1,
        parent_id: 10,
        open_in: 'chat',
        agent: 'codex',
        title: 'Implement auth',
        worktree_path: 'D:/repo/.wt/feat',
        created_at: 1700000000
      },
      store
    )

    expect(opened).toBe(true)
    expect(createUnifiedTab).toHaveBeenCalledTimes(1)
    expect(createUnifiedTab).toHaveBeenCalledWith(worktreeId, 'agent-session', {
      id: structuredAgentSessionTabId('42'),
      entityId: '42',
      agentSessionAgent: 'codex',
      label: 'Implement auth',
      activate: false,
      recordFocus: false,
      recordInteraction: false
    })
  })

  it('does not duplicate a tab when the child chat already has one', () => {
    const worktreeId = '1::D:/repo/.wt/feat'
    const { store, createUnifiedTab } = makeMockStore([
      { id: worktreeId, repoId: '1', path: 'D:/repo/.wt/feat' }
    ])
    const orch = {
      id: 42,
      project_id: 1,
      parent_id: 10,
      open_in: 'chat',
      agent: 'claude',
      title: 'Task',
      worktree_path: 'D:/repo/.wt/feat',
      created_at: 1700000000
    }

    expect(openChildChatTabIfNeeded(orch, store)).toBe(true)
    expect(openChildChatTabIfNeeded(orch, store)).toBe(false)
    expect(createUnifiedTab).toHaveBeenCalledTimes(1)
  })

  it('ignores root orchestrators and terminal children, and reacts to orch_changed events', () => {
    const { store, createUnifiedTab } = makeMockStore()
    const unsub = installTauriChildChatTabSync(() => store)

    mockState.emit('orch_changed', {
      orchestrator: {
        id: 10,
        project_id: 1,
        parent_id: null,
        open_in: 'chat',
        agent: 'claude',
        worktree_path: 'D:/repo',
        created_at: 1700000000
      }
    })
    mockState.emit('orch_changed', {
      orchestrator: {
        id: 11,
        project_id: 1,
        parent_id: 10,
        open_in: 'terminal',
        agent: 'claude',
        worktree_path: 'D:/repo',
        created_at: 1700000000
      }
    })
    expect(createUnifiedTab).not.toHaveBeenCalled()

    mockState.emit('orch_changed', {
      orchestrator: {
        id: 12,
        project_id: 1,
        parent_id: 10,
        open_in: 'chat',
        agent: 'agy',
        worktree_path: 'D:/repo',
        created_at: 1700000000
      }
    })
    expect(createUnifiedTab).toHaveBeenCalledTimes(1)
    expect(createUnifiedTab).toHaveBeenCalledWith(
      '1::D:/repo',
      'agent-session',
      expect.objectContaining({
        entityId: '12',
        agentSessionAgent: 'antigravity',
        activate: false,
        recordFocus: false
      })
    )
    unsub()
  })
})
