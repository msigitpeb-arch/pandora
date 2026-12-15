import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { PreloadApi } from '../../../../preload/api-types'
import { UNPUBLISHED_WORKTREE_PUBLICATION_EPOCH } from '../../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import { listActivationPtySessions } from '../../lib/workspace/activation/worktree-activation-pty-inventory'
import {
  runWorktreeAgentActivationGate,
  waitForWorkspaceSessionReady
} from '../../lib/workspace/activation/worktree-agent-activation-gate'
import { readWorktreeStructuredActivationInventory } from '../../lib/workspace/activation/worktree-agent-structured-inventory'
import { readWorktreeLiveTerminalSurfaceOwners } from '../../lib/workspace/ownership/worktree-live-terminal-surface-owners'
import type { WorktreeOperationRouteState } from '../../lib/workspace/ownership/worktree-operation-route'
import { createTauriPtyApi } from './pty-api'
import { createTauriRuntimeApi } from './runtime-api'

type GateDeps = Parameters<typeof runWorktreeAgentActivationGate>[1]
type ActivationStore = ReturnType<GateDeps['getState']>

type MockActivationStore = ActivationStore &
  WorktreeOperationRouteState & {
    workspaceSessionReady: boolean
    terminalStartupRestorationReady: boolean
  }

const WORKTREE_ID = 'repo-1::D:/repo/wt-blank'

const mockState = vi.hoisted(() => ({
  tauri: true,
  coreCall: vi.fn(),
  store: null as unknown as MockActivationStore
}))

vi.mock('../core/core-client', () => ({
  isTauriRuntime: () => mockState.tauri,
  coreCall: (...args: unknown[]) => mockState.coreCall(...args),
  onCoreEvent: () => () => {},
  onCoreReconnect: () => () => {}
}))

vi.mock('@/store/index', () => ({
  useAppStore: {
    getState: () => mockState.store,
    subscribe: () => () => {}
  }
}))

vi.mock('@/lib/agent-session/resume/resume-sleeping-agent-session', () => ({
  resumeSleepingAgentSessionsForWorktree: () => 0
}))

function createMockStore(): MockActivationStore {
  return {
    repos: [{ id: 'repo-1', connectionId: null, executionHostId: 'local' }],
    worktreesByRepo: {
      'repo-1': [{ id: WORKTREE_ID, repoId: 'repo-1', hostId: 'local' }]
    },
    workspaceSessionReady: true,
    terminalStartupRestorationReady: true,
    sleepingAgentSessionsByPaneKey: {},
    unifiedTabsByWorktree: {},
    closedTerminalTabTombstonesByTabId: {},
    ptyIdsByTabId: {},
    tabsByWorktree: {},
    terminalLayoutsByTabId: {},
    createTab: vi.fn() as unknown as ActivationStore['createTab'],
    setTabLayout: vi.fn() as unknown as ActivationStore['setTabLayout'],
    updateTabPtyId: vi.fn() as unknown as ActivationStore['updateTabPtyId'],
    replaceTerminalLayoutPanePtyId: vi.fn() as unknown as ActivationStore['replaceTerminalLayoutPanePtyId']
  }
}

function installTauriWindowApis(): {
  runtime: PreloadApi['runtime']
  pty: PreloadApi['pty']
} {
  const runtime = createTauriRuntimeApi()
  const pty = createTauriPtyApi() as Partial<PreloadApi['pty']> as PreloadApi['pty']
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      __TAURI_INTERNALS__: {},
      api: { runtime, pty }
    }
  })
  return { runtime, pty }
}

describe('runtime-api', () => {
  beforeEach(() => {
    mockState.tauri = true
    mockState.coreCall.mockReset()
    mockState.store = createMockStore()
    installTauriWindowApis()
  })

  it('handles session.tabs.list with empty snapshot and stripped id prefix', async () => {
    const runtime = createTauriRuntimeApi()

    const prefixed = await runtime.call({
      method: 'session.tabs.list',
      params: { worktree: `id:${WORKTREE_ID}` }
    })
    expect(prefixed).toEqual({
      id: 'tauri-session-tabs-list',
      ok: true,
      result: {
        worktree: WORKTREE_ID,
        publicationEpoch: UNPUBLISHED_WORKTREE_PUBLICATION_EPOCH,
        snapshotVersion: 0,
        activeGroupId: null,
        activeTabId: null,
        activeTabType: null,
        tabs: []
      },
      _meta: { runtimeId: 'tauri-local' }
    })

    const unprefixed = await runtime.call({
      method: 'session.tabs.list',
      params: { worktree: WORKTREE_ID }
    })
    expect(unprefixed.ok).toBe(true)
    if (unprefixed.ok) {
      expect(unprefixed.result).toMatchObject({ worktree: WORKTREE_ID, tabs: [] })
    }
  })

  it('returns false from readWorktreeStructuredActivationInventory with Tauri runtime adapter', async () => {
    const inventory = await readWorktreeStructuredActivationInventory(WORKTREE_ID)
    expect(inventory).toBe(false)
  })

  it('resolves runWorktreeAgentActivationGate to empty (not blocked) for worktree without panes', async () => {
    mockState.coreCall.mockImplementation(async (method: string) => {
      if (method === 'pane.list') return []
      return null
    })

    const outcome = await runWorktreeAgentActivationGate(WORKTREE_ID, {
      getState: () => mockState.store,
      awaitReady: waitForWorkspaceSessionReady,
      listSessions: () => listActivationPtySessions(mockState.store, WORKTREE_ID),
      listSurfaceOwners: readWorktreeLiveTerminalSurfaceOwners,
      hasStructuredSession: readWorktreeStructuredActivationInventory,
      resume: () => 0
    })

    expect(outcome).toBe('empty')
    expect(mockState.coreCall).toHaveBeenCalledWith('pane.list', {})
  })
})
