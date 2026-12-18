import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { PreloadApi } from '../../../../preload/api-types'
import { UNPUBLISHED_WORKTREE_PUBLICATION_EPOCH } from '../../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import { listActivationPtySessions } from '../../lib/workspace/activation/worktree-activation-pty-inventory'
import {
  runWorktreeAgentActivationGate,
  waitForWorkspaceSessionReady
} from '../../lib/workspace/activation/worktree-agent-activation-gate'
import { gateAndReseedEmptyWorkspace } from '../../lib/workspace/activation/worktree-activation-gated-empty-reseed'
import { ensureWorktreeHasInitialTerminal } from '../../lib/workspace/activation/initial-surface/worktree-initial-terminal-seeding'
import { readWorktreeStructuredActivationInventory } from '../../lib/workspace/activation/worktree-agent-structured-inventory'
import { readWorktreeLiveTerminalSurfaceOwners } from '../../lib/workspace/ownership/worktree-live-terminal-surface-owners'
import type { WorktreeOperationRouteState } from '../../lib/workspace/ownership/worktree-operation-route'
import type { AppState } from '../../store/types'
import { resetPaneStartOwnersForTests } from '../../store/terminals/tabs/creation/pane-start-owner'
import { createInitialTerminalThroughLayoutOwner } from '../../store/terminals/tabs/creation/terminal-tab-create-through-layout-owner'
import { singlePaneLayoutSnapshot } from '../../store/terminals/layout/terminal-single-pane-layout'
import { createTauriPtyApi } from './pty-api'
import { resetWindowTabStartRegistry } from './pty-window-tab-registry'
import { createTauriRuntimeApi } from './runtime-api'

type GateDeps = Parameters<typeof runWorktreeAgentActivationGate>[1]
type ActivationStore = ReturnType<GateDeps['getState']>

type MockActivationStore = ActivationStore &
  WorktreeOperationRouteState &
  Pick<
    AppState,
    | 'activeWorktreeId'
    | 'activeWorkspaceExecutionHostId'
    | 'workspaceSessionReady'
    | 'terminalStartupRestorationReady'
    | 'defaultTerminalTabsAppliedByWorktreeId'
    | 'pendingWorktreeCreations'
    | 'groupsByWorktree'
    | 'splitLandingGroupIds'
    | 'setActiveTab'
    | 'setTabCustomTitle'
    | 'setTabColor'
    | 'markDefaultTerminalTabsApplied'
    | 'reconcileWorktreeTabModel'
    | 'queueTabIssueCommandSplit'
    | 'queueTabInitialCwd'
    | 'closeTab'
    | 'getKnownWorktreeById'
  >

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

function appendMockTab(store: MockActivationStore, worktreeId: string) {
  const existing = store.tabsByWorktree[worktreeId] ?? []
  const tabId = `tab-${existing.length + 1}`
  const leafId = `leaf-${existing.length + 1}`
  const created = {
    id: tabId,
    ptyId: null,
    worktreeId,
    title: `Terminal ${existing.length + 1}`,
    defaultTitle: `Terminal ${existing.length + 1}`,
    customTitle: null,
    color: null,
    sortOrder: existing.length,
    createdAt: 1
  }
  store.tabsByWorktree[worktreeId] = [...existing, created]
  store.terminalLayoutsByTabId[tabId] = singlePaneLayoutSnapshot(leafId)
  return created
}

function createMockStore(): MockActivationStore {
  const worktreeRow = {
    id: WORKTREE_ID,
    repoId: 'repo-1',
    hostId: 'local' as const,
    path: 'D:/repo/wt-blank'
  }
  const store: MockActivationStore = {
    repos: [{ id: 'repo-1', connectionId: null, executionHostId: 'local' }],
    worktreesByRepo: { 'repo-1': [worktreeRow] },
    activeWorktreeId: WORKTREE_ID,
    activeWorkspaceExecutionHostId: 'local',
    workspaceSessionReady: true,
    terminalStartupRestorationReady: true,
    sleepingAgentSessionsByPaneKey: {},
    unifiedTabsByWorktree: {},
    closedTerminalTabTombstonesByTabId: {},
    ptyIdsByTabId: {},
    tabsByWorktree: {},
    terminalLayoutsByTabId: {},
    defaultTerminalTabsAppliedByWorktreeId: {},
    pendingWorktreeCreations: {},
    groupsByWorktree: {},
    splitLandingGroupIds: {},
    createTab: vi.fn((worktreeId: string) =>
      appendMockTab(store, worktreeId)
    ) as unknown as ActivationStore['createTab'],
    setActiveTab: vi.fn(),
    setTabCustomTitle: vi.fn(),
    setTabColor: vi.fn(),
    markDefaultTerminalTabsApplied: vi.fn(),
    reconcileWorktreeTabModel: vi.fn((worktreeId: string) => ({
      renderableTabCount: store.tabsByWorktree[worktreeId]?.length ?? 0
    })) as unknown as MockActivationStore['reconcileWorktreeTabModel'],
    queueTabIssueCommandSplit: vi.fn(),
    queueTabInitialCwd: vi.fn(),
    closeTab: vi.fn(),
    getKnownWorktreeById: vi.fn((worktreeId: string) =>
      Object.values(store.worktreesByRepo ?? {})
        .flat()
        .find((worktree) => worktree.id === worktreeId)
    ) as unknown as AppState['getKnownWorktreeById'],
    setTabLayout: vi.fn() as unknown as ActivationStore['setTabLayout'],
    updateTabPtyId: vi.fn() as unknown as ActivationStore['updateTabPtyId'],
    replaceTerminalLayoutPanePtyId: vi.fn() as unknown as ActivationStore['replaceTerminalLayoutPanePtyId']
  }
  return store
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
    resetWindowTabStartRegistry()
    resetPaneStartOwnersForTests()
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

  it('creates exactly one single-pane tab and one PTY for Blank Terminal activation with Tauri adapters', async () => {
    mockState.coreCall.mockImplementation(async (method: string) => {
      if (method === 'pane.list') return []
      if (method === 'pane.spawn') return { id: 101 }
      if (method === 'pane.attach') return { scrollback: '' }
      return { ok: true }
    })

    gateAndReseedEmptyWorkspace(WORKTREE_ID, {
      callerProvidesSurface: false,
      seedUserDefaultSurface: false,
      executionHostId: 'local'
    })

    // Layout owner startup activation checks the same worktree after gate resolution.
    const started = createInitialTerminalThroughLayoutOwner(
      () => mockState.store as unknown as AppState,
      WORKTREE_ID,
      () => mockState.store.createTab(WORKTREE_ID, undefined, undefined, { pendingActivationSpawn: true })
    )
    expect(started).toBe(true)

    await vi.waitFor(() => {
      expect(mockState.store.createTab).toHaveBeenCalledTimes(1)
      expect(mockState.coreCall).toHaveBeenCalledWith('pane.list', {})
    })
    await Promise.resolve()
    await Promise.resolve()

    expect(mockState.store.createTab).toHaveBeenCalledTimes(1)
    const createdTab = mockState.store.tabsByWorktree[WORKTREE_ID]?.[0]
    expect(createdTab?.id).toBe('tab-1')
    const layout = mockState.store.terminalLayoutsByTabId['tab-1']
    expect(layout?.root?.type).toBe('leaf')

    const leafId = layout?.root?.type === 'leaf' ? layout.root.leafId : 'leaf-1'
    const attached = await window.api.pty.attachPane!({
      worktreeId: WORKTREE_ID,
      tabId: 'tab-1',
      leafId,
      cols: 120,
      rows: 30
    })
    expect(attached).toEqual({ state: 'attached', terminal: { id: '101' } })
    expect(mockState.coreCall.mock.calls.filter(([method]) => method === 'pane.spawn')).toHaveLength(1)
  })

  it('creates one single-pane tab via layout owner fallback when selecting an empty worktree and skips duplicate seed for agent activation', async () => {
    mockState.coreCall.mockResolvedValue([])

    const handled = createInitialTerminalThroughLayoutOwner(
      () => mockState.store as unknown as AppState,
      WORKTREE_ID,
      () => mockState.store.createTab(WORKTREE_ID, undefined, undefined, { pendingActivationSpawn: true })
    )
    expect(handled).toBe(true)

    await vi.waitFor(() => {
      expect(mockState.store.createTab).toHaveBeenCalledTimes(1)
    })
    expect(mockState.store.terminalLayoutsByTabId['tab-1']?.root?.type).toBe('leaf')

    const secondMock = createMockStore()
    const agentTabId = ensureWorktreeHasInitialTerminal(
      secondMock as unknown as Parameters<typeof ensureWorktreeHasInitialTerminal>[0],
      WORKTREE_ID,
      { command: 'claude', launchAgent: 'claude' }
    )
    expect(agentTabId).toBe('tab-1')
    expect(secondMock.createTab).toHaveBeenCalledTimes(1)
    expect(secondMock.terminalLayoutsByTabId['tab-1']?.root?.type).toBe('leaf')
  })
})
