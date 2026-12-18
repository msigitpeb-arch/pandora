import { describe, expect, it } from 'vitest'
import { moveOrchestratorTabFirst } from './orchestrator-tab-order'

type TestTab = {
  id: string
  kind: 'terminal' | 'editor' | 'chat'
  isOrchestrator?: boolean
}

describe('orchestrator-tab-order', () => {
  it('moves orchestrator chat tab to first position among chat tabs without moving other tabs', () => {
    const tabs: TestTab[] = [
      { id: 'term-1', kind: 'terminal' },
      { id: 'chat-sub-1', kind: 'chat' },
      { id: 'ed-1', kind: 'editor' },
      { id: 'chat-orch', kind: 'chat', isOrchestrator: true },
      { id: 'chat-sub-2', kind: 'chat' }
    ]

    const result = moveOrchestratorTabFirst(
      tabs,
      (tab) => tab.kind === 'chat',
      (tab) => tab.isOrchestrator === true
    )

    expect(result.map((t) => t.id)).toEqual([
      'term-1',
      'chat-orch',
      'ed-1',
      'chat-sub-1',
      'chat-sub-2'
    ])
  })

  it('returns the same array when orchestrator tab is already first among chat tabs', () => {
    const tabs: TestTab[] = [
      { id: 'term-1', kind: 'terminal' },
      { id: 'chat-orch', kind: 'chat', isOrchestrator: true },
      { id: 'chat-sub-1', kind: 'chat' }
    ]

    const result = moveOrchestratorTabFirst(
      tabs,
      (tab) => tab.kind === 'chat',
      (tab) => tab.isOrchestrator === true
    )

    expect(result).toBe(tabs)
  })
})
