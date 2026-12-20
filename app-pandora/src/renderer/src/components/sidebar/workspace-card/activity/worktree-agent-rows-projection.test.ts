import { describe, expect, it, vi } from 'vitest'
import type { DashboardAgentRow } from '@/components/dashboard/rows/dashboard-agent-row'
import type { AppState } from '@/store/types'

vi.mock('@/tauri/core/core-client', () => ({
  coreCall: vi.fn(),
  isTauriRuntime: () => true
}))

vi.mock('@/tauri/orchestration/orchestration-settings', () => ({
  getOrchestrationSettingsSnapshot: () => ({ enabled: true, maxWorkers: 3 })
}))

import { createWorktreeAgentRowsSelector } from './worktree-agent-rows-projection'

function makeRow(paneKey: string, isOrchestrator = false): DashboardAgentRow {
  return {
    paneKey,
    agentType: 'claude',
    rowSource: 'live',
    state: 'working',
    startedAt: 1000,
    tab: {
      id: paneKey.split(':')[0],
      ptyId: null,
      worktreeId: '1::/wt',
      title: paneKey,
      customTitle: null,
      color: null,
      sortOrder: 0,
      createdAt: 1000,
      isOrchestrator
    },
    entry: {
      paneKey,
      state: 'working',
      prompt: '',
      updatedAt: 1000,
      stateStartedAt: 1000,
      stateHistory: []
    }
  }
}

function makeState(rows: DashboardAgentRow[], listImpl = () => rows): AppState {
  return {
    worktreesByRepo: {
      'repo-1': [{ id: '1::/wt', isOrchestrator: true }]
    },
    agentStatusByPaneKey: {
      projection: {
        list: listImpl
      }
    }
  } as unknown as AppState
}

describe('createWorktreeAgentRowsSelector (orchestrator)', () => {
  it('returns the same rows reference when inputs are unchanged', () => {
    const select = createWorktreeAgentRowsSelector('1::/wt')
    const rows = [
      makeRow('tab-orch:leaf-1', true),
      makeRow('tab-sub1:leaf-1', false),
      makeRow('tab-sub2:leaf-1', false)
    ]
    const state = makeState(rows)

    const first = select(state)
    const second = select(state)

    expect(second).toBe(first)
    expect(second).toHaveLength(3)
    expect(second[0]).toBe(first[0])
    expect(second[1]).toBe(first[1])
    expect(second[2]).toBe(first[2])
    expect(first[1].entry.orchestration?.parentPaneKey).toBe('tab-orch:leaf-1')
    expect(first[2].entry.orchestration?.parentPaneKey).toBe('tab-orch:leaf-1')
  })

  it('reuses synthesized rows when projection.list returns a new array with identical rows', () => {
    const select = createWorktreeAgentRowsSelector('1::/wt')
    const rows = [
      makeRow('tab-orch:leaf-1', true),
      makeRow('tab-sub1:leaf-1', false),
      makeRow('tab-sub2:leaf-1', false)
    ]
    const state = makeState(rows, () => [...rows])

    const first = select(state)
    const second = select(state)

    expect(second).toBe(first)
    expect(second[1]).toBe(first[1])
    expect(second[2]).toBe(first[2])
  })

  it('updates only the changed row when a sub-agent entry changes', () => {
    const select = createWorktreeAgentRowsSelector('1::/wt')
    const orch = makeRow('tab-orch:leaf-1', true)
    const sub1 = makeRow('tab-sub1:leaf-1', false)
    const sub2 = makeRow('tab-sub2:leaf-1', false)

    const first = select(makeState([orch, sub1, sub2]))
    const updatedSub1: DashboardAgentRow = {
      ...sub1,
      state: 'done',
      entry: { ...sub1.entry, state: 'done' }
    }
    const second = select(makeState([orch, updatedSub1, sub2]))

    expect(second).not.toBe(first)
    expect(second[0]).toBe(first[0])
    expect(second[1]).not.toBe(first[1])
    expect(second[1].entry.state).toBe('done')
    expect(second[2]).toBe(first[2])
  })
})
