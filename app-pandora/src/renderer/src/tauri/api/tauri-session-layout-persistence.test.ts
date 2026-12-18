import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mockState = vi.hoisted(() => ({
  tauri: true,
  coreStore: new Map<string, string>(),
  coreCall: vi.fn()
}))

vi.mock('../core/core-client', () => ({
  isTauriRuntime: () => mockState.tauri,
  coreCall: (...args: unknown[]) => mockState.coreCall(...args)
}))

import { getDefaultWorkspaceSession } from '../../../../shared/orca-profiles/constants'
import type {
  TerminalLayoutSnapshot,
  TerminalTab
} from '../../../../shared/workspace-layout/terminal-tab-types'
import {
  forgetWindowLayoutCopies,
  hasWindowLayoutCopy,
  mainOwnsLayoutOf,
  withMainOwnedView
} from '../../lib/workspace/persistence/main-owned-session-saves'
import { seedHydratedMainOwnedSessionBaselines } from '../../lib/workspace/persistence/window-layout-copy-state'
import { isNoopMainOwnedWholePatch } from '../../lib/workspace/persistence/secondary-window-session-patch'
import { windowAcknowledgedSessionEntries } from '../../lib/workspace/persistence/workspace-session-acknowledged-entries'
import {
  patchHostSlice,
  type HostPersistenceState
} from '../../lib/workspace/persistence/workspace-session-host-entries-write'
import { patchWorkspaceSessionByHost } from '../../lib/workspace/persistence/workspace-session-host-persistence'
import { patchWorkspaceSessionEntriesByHost } from '../../lib/workspace/persistence/workspace-session-keyed-host-write'
import { clearCoreKvCache } from '../core/core-kv-store'
import {
  createSafeDefaultSettings,
  createTauriSettingsStateApi,
  hydrateTauriPersistence
} from './settings-api'

function installWindowStub(): () => void {
  const storage = new Map<string, string>()
  const prevWindow = globalThis.window
  const prevNavigator = globalThis.navigator
  const localStorage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'clear'> = {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, val) => {
      storage.set(key, val)
    },
    removeItem: (key) => {
      storage.delete(key)
    },
    clear: () => {
      storage.clear()
    }
  }
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    writable: true,
    value: { localStorage }
  })
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    writable: true,
    value: { userAgent: 'Windows' }
  })
  return () => {
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      writable: true,
      value: prevWindow
    })
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      writable: true,
      value: prevNavigator
    })
  }
}

function setupCoreMock(): void {
  mockState.coreCall.mockImplementation(async (method: string, params?: Record<string, unknown>) => {
    const key = typeof params?.key === 'string' ? params.key : ''
    if (method === 'setting.get') {
      return { value: mockState.coreStore.get(key) ?? null }
    }
    if (method === 'setting.set') {
      mockState.coreStore.set(key, String(params?.value ?? ''))
      return { ok: true }
    }
    return null
  })
}

const sampleTab: TerminalTab = {
  id: 'tab-1',
  ptyId: 'pty-1',
  worktreeId: 'wt-1',
  title: 'Terminal 1',
  customTitle: null,
  color: null,
  sortOrder: 0,
  createdAt: 1000
}

const sampleLayout: TerminalLayoutSnapshot = {
  root: { type: 'leaf', leafId: 'leaf-1' },
  activeLeafId: 'leaf-1',
  expandedLeafId: null,
  ptyIdsByLeafId: { 'leaf-1': 'pty-1' }
}

const splitLayout: TerminalLayoutSnapshot = {
  root: {
    type: 'split',
    direction: 'vertical',
    first: { type: 'leaf', leafId: 'leaf-1' },
    second: { type: 'leaf', leafId: 'leaf-2' },
    ratio: 0.5
  },
  activeLeafId: 'leaf-2',
  expandedLeafId: null,
  ptyIdsByLeafId: { 'leaf-1': 'pty-1', 'leaf-2': 'pty-2' }
}

describe('tauri local layout persistence', () => {
  let restoreGlobals: (() => void) | null = null

  beforeEach(() => {
    restoreGlobals = installWindowStub()
    mockState.tauri = true
    mockState.coreStore.clear()
    mockState.coreCall.mockReset()
    setupCoreMock()
    clearCoreKvCache()
    forgetWindowLayoutCopies()
    windowAcknowledgedSessionEntries.forget()
  })

  afterEach(() => {
    forgetWindowLayoutCopies()
    windowAcknowledgedSessionEntries.forget()
    restoreGlobals?.()
    restoreGlobals = null
  })

  it('persists tabsByWorktree and terminalLayoutsByTabId for local host via patchHostSlice in Tauri', async () => {
    const safe = createSafeDefaultSettings()
    await hydrateTauriPersistence(safe)
    const { session } = createTauriSettingsStateApi(safe)
    seedHydratedMainOwnedSessionBaselines({ local: await session.get() })

    expect(mainOwnsLayoutOf('local')).toBe(false)
    expect(hasWindowLayoutCopy('local')).toBe(false)

    await patchHostSlice(
      session,
      {
        activeTabId: sampleTab.id,
        tabsByWorktree: { 'wt-1': [sampleTab] },
        terminalLayoutsByTabId: { [sampleTab.id]: sampleLayout }
      },
      'local',
      windowAcknowledgedSessionEntries
    )

    const loaded = await session.get()
    expect(loaded.activeTabId).toBe(sampleTab.id)
    expect(loaded.tabsByWorktree).toEqual({ 'wt-1': [sampleTab] })
    expect(loaded.terminalLayoutsByTabId).toEqual({ [sampleTab.id]: sampleLayout })

    const stored = JSON.parse(mockState.coreStore.get('orca.workspaceSession') ?? '{}')
    expect(stored.tabsByWorktree).toEqual({ 'wt-1': [sampleTab] })
    expect(stored.terminalLayoutsByTabId).toEqual({ [sampleTab.id]: sampleLayout })
  })

  it('keeps keyed writes and non-view layout fields working in Tauri', async () => {
    const safe = createSafeDefaultSettings()
    await hydrateTauriPersistence(safe)
    const { session } = createTauriSettingsStateApi(safe)
    seedHydratedMainOwnedSessionBaselines({ local: await session.get() })

    const hostState: HostPersistenceState = {
      repos: [{ id: 'r1' }],
      worktreesByRepo: { r1: [] },
      tabsByWorktree: { 'wt-1': [sampleTab] }
    }

    expect(
      isNoopMainOwnedWholePatch(
        { tabGroupLayouts: { 'wt-1': { type: 'leaf', groupId: 'group-1' } } },
        hostState,
        true
      )
    ).toBe(false)

    await patchWorkspaceSessionByHost(
      session,
      {
        activeTabId: sampleTab.id,
        tabsByWorktree: { 'wt-1': [sampleTab] },
        terminalLayoutsByTabId: { [sampleTab.id]: sampleLayout },
        tabGroupLayouts: { 'wt-1': { type: 'leaf', groupId: 'group-1' } }
      },
      hostState,
      windowAcknowledgedSessionEntries,
      ['tabsByWorktree', 'terminalLayoutsByTabId', 'layoutByWorktree']
    ).written

    const keyedWrite = patchWorkspaceSessionEntriesByHost(
      session,
      ['terminalLayoutsByTabId'],
      () => ({
        entries: {
          terminalLayoutsByTabId: { [sampleTab.id]: splitLayout }
        }
      }),
      hostState,
      windowAcknowledgedSessionEntries
    )
    expect(keyedWrite).not.toBeNull()
    await keyedWrite

    const loaded = await session.get()
    expect(loaded.tabsByWorktree).toEqual({ 'wt-1': [sampleTab] })
    expect(loaded.terminalLayoutsByTabId).toEqual({ [sampleTab.id]: splitLayout })
    expect(loaded.tabGroupLayouts).toEqual({ 'wt-1': { type: 'leaf', groupId: 'group-1' } })
  })

  it('preserves layout fields on snapshot saves via withMainOwnedView in Tauri', async () => {
    const safe = createSafeDefaultSettings()
    await hydrateTauriPersistence(safe)
    const { session } = createTauriSettingsStateApi(safe)

    const mapped = withMainOwnedView({
      state: {
        ...getDefaultWorkspaceSession(),
        activeTabId: sampleTab.id,
        tabsByWorktree: { 'wt-1': [sampleTab] },
        terminalLayoutsByTabId: { [sampleTab.id]: sampleLayout }
      },
      hostId: 'local'
    })
    expect(mapped.view).toBeUndefined()

    await session.set(mapped.state, mapped.hostId)

    const loaded = await session.get()
    expect(loaded.tabsByWorktree).toEqual({ 'wt-1': [sampleTab] })
    expect(loaded.terminalLayoutsByTabId).toEqual({ [sampleTab.id]: sampleLayout })
  })

  it('keeps mainOwnsLayoutOf("local") true when isTauriRuntime is false', () => {
    mockState.tauri = false
    expect(mainOwnsLayoutOf('local')).toBe(true)
    expect(mainOwnsLayoutOf(undefined)).toBe(true)
    expect(mainOwnsLayoutOf('runtime:env-1')).toBe(false)
    expect(
      isNoopMainOwnedWholePatch(
        { tabGroupLayouts: { 'wt-1': { type: 'leaf', groupId: 'group-1' } } },
        { repos: [], worktreesByRepo: {} },
        true
      )
    ).toBe(true)
  })
})
