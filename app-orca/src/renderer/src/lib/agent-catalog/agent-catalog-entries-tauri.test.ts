import { afterEach, describe, expect, it, vi } from 'vitest'

const mockState = vi.hoisted(() => ({
  tauri: false
}))

vi.mock('@/tauri/core/core-client', () => ({
  isTauriRuntime: () => mockState.tauri
}))

import { buildAgentCatalogEntries } from './agent-catalog-entries'

describe('buildAgentCatalogEntries Tauri filter', () => {
  afterEach(() => {
    mockState.tauri = false
  })

  it('excludes claude-agent-teams when running in Tauri', () => {
    mockState.tauri = true
    const ids = buildAgentCatalogEntries().map((entry) => entry.id)
    expect(ids).not.toContain('claude-agent-teams')
    expect(ids).toContain('claude')
  })

  it('includes claude-agent-teams outside Tauri', () => {
    mockState.tauri = false
    const ids = buildAgentCatalogEntries().map((entry) => entry.id)
    expect(ids).toContain('claude-agent-teams')
  })
})
