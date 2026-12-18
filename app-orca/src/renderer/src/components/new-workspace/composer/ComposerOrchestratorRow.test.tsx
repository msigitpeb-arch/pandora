import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { coreCallMock, isTauriRuntimeMock } = vi.hoisted(() => ({
  coreCallMock: vi.fn(),
  isTauriRuntimeMock: vi.fn(() => true)
}))

vi.mock('@/tauri/core/core-client', () => ({
  coreCall: coreCallMock,
  isTauriRuntime: isTauriRuntimeMock,
  onCoreEvent: vi.fn(() => () => {})
}))

import {
  resetOrchestrationSettingsCacheForTest,
  setOrchestrationEnabled
} from '@/tauri/orchestration/orchestration-settings'
import { createTauriWorktreesApi } from '@/tauri/api/worktrees-api'
import { ComposerOrchestratorRow } from './ComposerOrchestratorRow'

describe('ComposerOrchestratorRow & orch.create is_orchestrator', () => {
  beforeEach(() => {
    resetOrchestrationSettingsCacheForTest()
    coreCallMock.mockReset()
    coreCallMock.mockResolvedValue({ ok: true })
    isTauriRuntimeMock.mockReturnValue(true)
  })

  it('does not render when orchestration mode is disabled', () => {
    const html = renderToStaticMarkup(<ComposerOrchestratorRow checked onCheckedChange={vi.fn()} />)
    expect(html).toBe('')
  })

  it('renders checked by default when orchestration mode is enabled', async () => {
    await setOrchestrationEnabled(true)
    const html = renderToStaticMarkup(<ComposerOrchestratorRow checked onCheckedChange={vi.fn()} />)
    expect(html).toContain('Orchestrator')
    expect(html).toContain('This chat plans the work and can start sub-agents in this workspace.')
    expect(html).toContain('data-state="checked"')
  })

  it('forwards is_orchestrator to core orch.create', async () => {
    coreCallMock.mockImplementation(async (method: string) => {
      if (method === 'orch.create') {
        return {
          id: 1,
          project_id: 2,
          worktree_path: '/tmp/wt',
          branch: 'feat',
          created_at: 1000,
          is_orchestrator: true
        }
      }
      if (method === 'orch.list') {
        return []
      }
      return {}
    })

    const api = createTauriWorktreesApi()
    const created = await api.create({
      repoId: '2',
      name: 'feat',
      isOrchestrator: true
    })

    expect(coreCallMock).toHaveBeenCalledWith(
      'orch.create',
      expect.objectContaining({ is_orchestrator: true })
    )
    expect(created.worktree.isOrchestrator).toBe(true)

    await api.create({
      repoId: '2',
      name: 'plain',
      isOrchestrator: false
    })
    expect(coreCallMock).toHaveBeenCalledWith(
      'orch.create',
      expect.objectContaining({ is_orchestrator: false })
    )
  })
})
