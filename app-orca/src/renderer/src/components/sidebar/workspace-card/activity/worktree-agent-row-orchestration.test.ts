import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DashboardAgentRow } from '@/components/dashboard/rows/dashboard-agent-row'
import { buildAgentRowLineageTree } from '@/components/dashboard/rows/agent-row-lineage-model'

const { coreCallMock, isTauriRuntimeMock } = vi.hoisted(() => ({
  coreCallMock: vi.fn(),
  isTauriRuntimeMock: vi.fn(() => true)
}))

vi.mock('@/tauri/core/core-client', () => ({
  coreCall: coreCallMock,
  isTauriRuntime: isTauriRuntimeMock
}))

import {
  resetOrchestrationSettingsCacheForTest,
  setOrchestrationEnabled
} from '@/tauri/orchestration/orchestration-settings'
import { projectOrchestratorAgentRows } from './worktree-agent-row-orchestration'
import { buildAgentMarkStackSummary } from './worktree-card-agent-mark-stack-model'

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

describe('worktree-agent-row-orchestration', () => {
  beforeEach(() => {
    resetOrchestrationSettingsCacheForTest()
    coreCallMock.mockReset()
    coreCallMock.mockResolvedValue({ ok: true })
    isTauriRuntimeMock.mockReturnValue(true)
  })

  it('places orchestrator first and sets parentPaneKey on sub-agents when enabled', () => {
    const sub1 = makeRow('tab-sub1:leaf-1', false)
    const orch = makeRow('tab-orch:leaf-1', true)
    const sub2 = makeRow('tab-sub2:leaf-1', false)

    const projected = projectOrchestratorAgentRows([sub1, orch, sub2], {
      enabled: true,
      isOrchestratorWorkspace: true
    })

    expect(projected.map((r) => r.paneKey)).toEqual([
      'tab-orch:leaf-1',
      'tab-sub1:leaf-1',
      'tab-sub2:leaf-1'
    ])
    expect(projected[0].entry.orchestration?.parentPaneKey).toBeUndefined()
    expect(projected[1].entry.orchestration?.parentPaneKey).toBe('tab-orch:leaf-1')
    expect(projected[2].entry.orchestration?.parentPaneKey).toBe('tab-orch:leaf-1')
  })

  it('leaves rows flat without parentPaneKey when mode is off', () => {
    const sub1 = makeRow('tab-sub1:leaf-1', false)
    const orch = makeRow('tab-orch:leaf-1', true)
    const sub2 = makeRow('tab-sub2:leaf-1', false)

    const projected = projectOrchestratorAgentRows([sub1, orch, sub2], {
      enabled: false,
      isOrchestratorWorkspace: true
    })

    expect(projected.map((r) => r.paneKey)).toEqual([
      'tab-sub1:leaf-1',
      'tab-orch:leaf-1',
      'tab-sub2:leaf-1'
    ])
    expect(projected[0].entry.orchestration?.parentPaneKey).toBeUndefined()
    expect(projected[2].entry.orchestration?.parentPaneKey).toBeUndefined()
  })

  it('dims sub-agent marks in mark stack summary when mode is enabled', async () => {
    await setOrchestrationEnabled(true)
    const sub1 = makeRow('tab-sub1:leaf-1', false)
    const orch = makeRow('tab-orch:leaf-1', true)
    const sub2 = makeRow('tab-sub2:leaf-1', false)

    const projected = projectOrchestratorAgentRows([sub1, orch, sub2], {
      enabled: true,
      isOrchestratorWorkspace: true
    })
    const tree = buildAgentRowLineageTree(projected)
    const summary = buildAgentMarkStackSummary(
      tree.rootRows,
      undefined,
      tree.childrenByParentPaneKey
    )

    expect(summary.marks).toHaveLength(3)
    expect(summary.marks[0].paneKey).toBe('tab-orch:leaf-1')
    expect(summary.marks[0].dimmed).toBeUndefined()
    expect(summary.marks[1]).toMatchObject({ paneKey: 'tab-sub1:leaf-1', dimmed: true })
    expect(summary.marks[2]).toMatchObject({ paneKey: 'tab-sub2:leaf-1', dimmed: true })
  })
})
