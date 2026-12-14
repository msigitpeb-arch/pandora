import { describe, expect, it } from 'vitest';
import { createInitialCoreModel } from './coreLogic';
import {
  applyTabOrder,
  buildTabViews,
  closeTabInList,
  filterAgentsForMenu,
  filterTabViews,
  loadTabOrder,
  openTabInList,
  reorderTabs,
  resolveWorkerStatus,
  saveTabOrder,
  tabOrderStorageKey,
  type TabRef
} from './tabLogic';

describe('tabLogic', () => {
  it('opens and closes tabs without duplicating entries', () => {
    let tabs: TabRef[] = [];
    tabs = openTabInList(tabs, { kind: 'orch', id: 1 });
    tabs = openTabInList(tabs, { kind: 'orch', id: 1 });
    tabs = openTabInList(tabs, { kind: 'worker', id: 4 });
    expect(tabs).toHaveLength(2);

    const closed = closeTabInList(tabs, { kind: 'worker', id: 4 }, { kind: 'worker', id: 4 });
    expect(closed.tabs).toEqual([{ kind: 'orch', id: 1 }]);
    expect(closed.nextActive).toEqual({ kind: 'orch', id: 1 });
  });

  it('builds tab labels and worker strip status', () => {
    const model = createInitialCoreModel();
    model.orchestrators = [
      {
        id: 1,
        project_id: 1,
        number: 1,
        slug: 'scrape',
        agent: 'claude',
        worktree_path: null,
        branch: null,
        pane_id: 2,
        created_at: 10
      }
    ];
    model.workers = [
      {
        id: 5,
        orchestrator_id: 1,
        task_id: 3,
        agent: 'agy',
        pane_id: 8,
        status: 'running',
        created_at: 10
      }
    ];
    const views = buildTabViews(
      [
        { kind: 'orch', id: 1 },
        { kind: 'worker', id: 5 }
      ],
      { kind: 'worker', id: 5 },
      model
    );
    expect(views[0].label).toBe('O1 · claude');
    expect(views[1].label).toBe('T3 · agy');
    expect(views[1].active).toBe(true);

    const st = resolveWorkerStatus(model.workers[0], undefined, 'blocked', undefined);
    expect(st).toEqual({ label: 'Needs you', needsYou: true, live: true });
  });

  it('opens, labels, and closes shell tabs', () => {
    const model = createInitialCoreModel();
    let tabs: TabRef[] = [{ kind: 'orch', id: 1 }];
    tabs = openTabInList(tabs, { kind: 'shell', id: 42 });
    tabs = openTabInList(tabs, { kind: 'shell', id: 42 });
    expect(tabs).toEqual([
      { kind: 'orch', id: 1 },
      { kind: 'shell', id: 42 }
    ]);

    const views = buildTabViews(tabs, { kind: 'shell', id: 42 }, model, { 42: 2 });
    expect(views[1]).toMatchObject({
      key: 'shell-42',
      kind: 'shell',
      id: 42,
      label: 'Shell · O2',
      active: true
    });

    const closed = closeTabInList(tabs, { kind: 'shell', id: 42 }, { kind: 'shell', id: 42 });
    expect(closed.tabs).toEqual([{ kind: 'orch', id: 1 }]);
    expect(closed.nextActive).toEqual({ kind: 'orch', id: 1 });
  });

  it('uses orchestrator title when set and falls back to O1 · agy', () => {
    const model = createInitialCoreModel();
    model.orchestrators = [
      {
        id: 1,
        project_id: 1,
        number: 1,
        slug: null,
        title: 'Perbaiki parser markdown',
        agent: 'agy',
        worktree_path: null,
        branch: null,
        pane_id: null,
        created_at: 10
      },
      {
        id: 2,
        project_id: 1,
        number: 2,
        slug: null,
        title: null,
        agent: 'agy',
        worktree_path: null,
        branch: null,
        pane_id: null,
        created_at: 20
      }
    ];
    const views = buildTabViews(
      [
        { kind: 'orch', id: 1 },
        { kind: 'orch', id: 2 }
      ],
      { kind: 'orch', id: 1 },
      model,
      {},
      { 1: 'working' }
    );
    expect(views[0].label).toBe('Perbaiki parser markdown');
    expect(views[0].working).toBe(true);
    expect(views[0].agent).toBe('agy');
    expect(views[1].label).toBe('O2 · agy');
    expect(views[1].working).toBe(false);
  });

  it('builds pending tab views with metadata and fallback label', () => {
    const model = createInitialCoreModel();
    const views = buildTabViews(
      [
        { kind: 'pending', id: 1 },
        { kind: 'pending', id: 2 }
      ],
      { kind: 'pending', id: 1 },
      model,
      {},
      {},
      { 1: { label: 'Setup auth', agent: 'claude', working: true } }
    );
    expect(views[0]).toEqual({
      key: 'pending-1',
      kind: 'pending',
      id: 1,
      label: 'Setup auth',
      active: true,
      agent: 'claude',
      working: true
    });
    expect(views[1]).toEqual({
      key: 'pending-2',
      kind: 'pending',
      id: 2,
      label: 'Workspace baru',
      active: false,
      agent: undefined,
      working: true
    });
  });

  it('reorders tabs, persists per window, and applies saved order', () => {
    const tabs: TabRef[] = [
      { kind: 'orch', id: 1 },
      { kind: 'orch', id: 2 },
      { kind: 'shell', id: 10 }
    ];
    const reordered = reorderTabs(tabs, 0, 2);
    expect(reordered).toEqual([
      { kind: 'orch', id: 2 },
      { kind: 'shell', id: 10 },
      { kind: 'orch', id: 1 }
    ]);
    expect(reorderTabs(tabs, -1, 1)).toBe(tabs);

    const store = new Map<string, string>();
    const mockStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      }
    };
    const key = tabOrderStorageKey('win-2');
    saveTabOrder(mockStorage, key, reordered);
    const saved = loadTabOrder(mockStorage, key);
    expect(saved).toEqual(['orch-2', 'shell-10', 'orch-1']);

    const withNew = [...tabs, { kind: 'worker' as const, id: 99 }];
    expect(applyTabOrder(withNew, saved)).toEqual([
      { kind: 'orch', id: 2 },
      { kind: 'shell', id: 10 },
      { kind: 'orch', id: 1 },
      { kind: 'worker', id: 99 }
    ]);
  });

  it('marks blocked orchestrator as asking and filters tabs and agents', () => {
    const model = createInitialCoreModel();
    model.orchestrators = [
      {
        id: 1,
        project_id: 1,
        number: 1,
        slug: null,
        title: 'Fix auth bug',
        agent: 'claude',
        worktree_path: null,
        branch: null,
        pane_id: null,
        created_at: 1
      }
    ];
    const views = buildTabViews([{ kind: 'orch', id: 1 }], null, model, {}, { 1: 'blocked' });
    expect(views[0].asking).toBe(true);
    expect(views[0].working).toBe(false);

    expect(filterTabViews(views, 'auth')).toHaveLength(1);
    expect(filterTabViews(views, 'missing')).toHaveLength(0);

    const agents = [
      {
        id: 'agy',
        name: 'Antigravity',
        verified: true,
        installed: true,
        version: '1.0',
        matches: true
      },
      {
        id: 'codex',
        name: 'Codex',
        verified: true,
        installed: false,
        version: null,
        matches: false
      }
    ];
    expect(filterAgentsForMenu(agents, 'codex').map((a) => a.id)).toEqual(['codex']);
  });
});
