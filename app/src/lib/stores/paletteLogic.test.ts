import { describe, expect, it } from 'vitest';
import { createInitialCoreModel, type CoreModel } from './coreLogic';
import { buildPaletteSections, clampSelectedIndex, cyclePaletteFilter } from './paletteLogic';

function sampleModel(): CoreModel {
  const m = createInitialCoreModel();
  m.projects = [
    { id: 1, path: '/a', name: 'api-billing', created_at: 1, branch: 'main', dirty: false },
    { id: 2, path: '/b', name: 'web-kasir', created_at: 2, branch: 'dev', dirty: true }
  ];
  m.orchestrators = [
    {
      id: 10,
      project_id: 1,
      number: 1,
      slug: 'checkout-fix',
      agent: 'claude',
      worktree_path: '/a/o1',
      branch: 'pandora/or1-checkout',
      pane_id: 4,
      created_at: 10
    }
  ];
  m.workers = [
    {
      id: 21,
      orchestrator_id: 10,
      task_id: 100,
      agent: 'opencode',
      pane_id: 5,
      status: 'running',
      created_at: 12
    }
  ];
  m.tasks = [
    {
      id: 100,
      orchestrator_id: 10,
      title: 'Tambah test invoice',
      spec: '',
      agent: 'opencode',
      status: 'on_going',
      created_at: 11,
      updated_at: 12
    }
  ];
  return m;
}

describe('paletteLogic', () => {
  it('cycles filter semua -> chat -> workspace -> semua and wraps index', () => {
    expect(cyclePaletteFilter('semua')).toBe('chat');
    expect(cyclePaletteFilter('chat')).toBe('workspace');
    expect(cyclePaletteFilter('workspace')).toBe('semua');
    expect(clampSelectedIndex(3, 3)).toBe(0);
    expect(clampSelectedIndex(-1, 3)).toBe(2);
    expect(clampSelectedIndex(0, 0)).toBe(-1);
  });

  it('builds chat and workspace sections and filters by query and mode', () => {
    const m = sampleModel();
    const all = buildPaletteSections(m, 1, '', 'semua');
    expect(all.chats).toHaveLength(2);
    expect(all.chats[0].shortcut).toBe('Ctrl 1');
    expect(all.workspaces).toHaveLength(2);
    expect(all.workspaces[0].badge).toBe('primary');

    const onlyInvoice = buildPaletteSections(m, 1, 'invoice', 'semua');
    expect(onlyInvoice.chats).toHaveLength(1);
    expect(onlyInvoice.chats[0].actionKind).toBe('worker');
    expect(onlyInvoice.workspaces).toHaveLength(0);

    const wsOnly = buildPaletteSections(m, 1, '', 'workspace');
    expect(wsOnly.chats).toHaveLength(0);
    expect(wsOnly.workspaces).toHaveLength(2);
  });
});
