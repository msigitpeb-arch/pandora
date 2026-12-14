import { describe, expect, it } from 'vitest';
import { createInitialCoreModel, type CoreModel } from './coreLogic';
import {
  buildActiveWorkspaces,
  buildAttentionItems,
  buildNotificationRows,
  findMissingDefaultAgent
} from './homeLogic';

function sampleModel(): CoreModel {
  const m = createInitialCoreModel();
  m.projects = [
    { id: 1, path: '/a', name: 'api-billing', created_at: 1, branch: 'main', dirty: false },
    { id: 2, path: '/b', name: 'web-kasir', created_at: 2, branch: 'main', dirty: false }
  ];
  m.orchestrators = [
    {
      id: 10,
      project_id: 1,
      number: 1,
      slug: 'o1',
      agent: 'claude',
      worktree_path: '/a/o1',
      branch: 'pandora/or1-o1',
      pane_id: 5,
      created_at: 10
    }
  ];
  m.workers = [
    {
      id: 21,
      orchestrator_id: 10,
      task_id: 101,
      agent: 'opencode',
      pane_id: 6,
      status: 'blocked',
      created_at: 20
    },
    {
      id: 22,
      orchestrator_id: 10,
      task_id: 102,
      agent: 'agy',
      pane_id: null,
      status: 'exited',
      created_at: 21
    }
  ];
  m.tasks = [
    {
      id: 101,
      orchestrator_id: 10,
      title: 'Butuh izin tulis tests/auth.ts',
      spec: '',
      agent: 'opencode',
      status: 'needs_you',
      created_at: 1,
      updated_at: 2
    },
    {
      id: 102,
      orchestrator_id: 10,
      title: 'Siap review endpoint',
      spec: '',
      agent: 'agy',
      status: 'review',
      created_at: 3,
      updated_at: 4
    }
  ];
  m.notifications = [
    {
      id: 1,
      kind: 'needs_you',
      orchestrator_id: 10,
      pane_id: 6,
      task_id: 101,
      title: 'Worker butuh izin tulis file',
      action: null,
      read: false,
      created_at: 1700000000
    },
    {
      id: 2,
      kind: 'done',
      orchestrator_id: 10,
      pane_id: null,
      task_id: 102,
      title: 'Build selesai',
      action: null,
      read: true,
      created_at: 1700000050
    }
  ];
  return m;
}

describe('homeLogic', () => {
  it('builds active workspaces with orchestrators and projects only plus terminal counts', () => {
    const rows = buildActiveWorkspaces(sampleModel());
    expect(rows).toHaveLength(2);
    expect(rows[0].kind).toBe('orch');
    expect(rows[0].termCount).toBe(2);
    expect(rows[0].meta).toBe('O1 · claude · 2 terminal');
    expect(rows[1].kind).toBe('project');
    expect(rows[1].projectName).toBe('web-kasir');
    expect(rows[1].termCount).toBe(0);
  });

  it('orders needs_you before review in attention list and filters notifications', () => {
    const m = sampleModel();
    const attn = buildAttentionItems(m);
    expect(attn.map((a) => [a.actionLabel, a.workerId])).toEqual([
      ['Balas', 21],
      ['Review', 22]
    ]);
    expect(buildNotificationRows(m, 'all')).toHaveLength(2);
    const actionOnly = buildNotificationRows(m, 'action');
    expect(actionOnly).toHaveLength(1);
    expect(actionOnly[0].actionLabel).toBe('Balas');
  });

  it('detects missing default agent only when agent list is present', () => {
    expect(findMissingDefaultAgent([], 'claude')).toBeNull();
    const agents = [
      {
        id: 'claude',
        name: 'Claude Code',
        verified: true,
        installed: false,
        version: null,
        matches: true
      },
      { id: 'codex', name: 'Codex', verified: true, installed: true, version: '1.0', matches: true }
    ];
    expect(findMissingDefaultAgent(agents, 'claude')?.id).toBe('claude');
    expect(findMissingDefaultAgent(agents, 'codex')).toBeNull();
    expect(findMissingDefaultAgent(agents, null)).toBeNull();
    expect(findMissingDefaultAgent([agents[0]], null)?.id).toBe('claude');
  });
});
