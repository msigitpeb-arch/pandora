import { describe, expect, it } from 'vitest';
import type { Orchestrator, TaskItem, WorkerRecord } from './coreLogic';
import { buildWorkflowColumns, columnForTaskStatus } from './workflowLogic';

const ORCHESTRATORS: Orchestrator[] = [
  {
    id: 10,
    project_id: 1,
    number: 1,
    slug: 'o1',
    agent: 'claude',
    worktree_path: '/repo/o1',
    branch: 'pandora/or1-o1',
    pane_id: 1,
    created_at: 100
  },
  {
    id: 11,
    project_id: 1,
    number: 2,
    slug: 'o2',
    agent: 'agy',
    worktree_path: '/repo/o2',
    branch: 'pandora/or2-o2',
    pane_id: 2,
    created_at: 200
  },
  {
    id: 20,
    project_id: 2,
    number: 1,
    slug: 'other',
    agent: 'claude',
    worktree_path: '/other/o1',
    branch: 'pandora/or1-other',
    pane_id: 3,
    created_at: 300
  }
];

const TASKS: TaskItem[] = [
  {
    id: 1,
    orchestrator_id: 10,
    title: 'Setup skema DB',
    spec: 'Buat migrasi',
    agent: null,
    status: 'ready',
    created_at: 1,
    updated_at: 1
  },
  {
    id: 2,
    orchestrator_id: 10,
    title: 'Refactor auth',
    spec: 'Pakai JWT',
    agent: 'opencode',
    status: 'needs_you',
    created_at: 2,
    updated_at: 2
  },
  {
    id: 3,
    orchestrator_id: 11,
    title: 'Uji integrasi',
    spec: '',
    agent: 'agy',
    status: 'review',
    created_at: 3,
    updated_at: 3
  },
  {
    id: 4,
    orchestrator_id: 10,
    title: 'Bersihkan lint',
    spec: 'Clippy OK',
    agent: null,
    status: 'done',
    created_at: 4,
    updated_at: 4
  },
  {
    id: 5,
    orchestrator_id: 20,
    title: 'Project lain',
    spec: '',
    agent: null,
    status: 'ready',
    created_at: 5,
    updated_at: 5
  }
];

const WORKERS: WorkerRecord[] = [
  {
    id: 99,
    orchestrator_id: 10,
    task_id: 2,
    agent: 'opencode',
    pane_id: 42,
    status: 'blocked',
    created_at: 2
  }
];

describe('workflowLogic', () => {
  it('groups project tasks into 4 columns with needs_you in On going', () => {
    const cols = buildWorkflowColumns(TASKS, ORCHESTRATORS, WORKERS, 1, null, {
      2: 'Izinkan tulis tests/auth.ts?'
    });
    expect(cols.map((c) => [c.key, c.cards.length])).toEqual([
      ['ready', 1],
      ['on_going', 1],
      ['review', 1],
      ['done', 1]
    ]);
    const needsCard = cols[1].cards[0];
    expect(needsCard.taskLabel).toBe('T2 · opencode');
    expect(needsCard.orchLabel).toBe('O1');
    expect(needsCard.needsYou).toBe(true);
    expect(needsCard.workerId).toBe(99);
    expect(needsCard.lastLine).toBe('Izinkan tulis tests/auth.ts?');
  });

  it('filters by orchestrator id and maps failed to On going', () => {
    expect(columnForTaskStatus('failed')).toBe('on_going');
    const o2Cols = buildWorkflowColumns(TASKS, ORCHESTRATORS, WORKERS, 1, 11);
    expect(o2Cols.map((c) => c.cards.length)).toEqual([0, 0, 1, 0]);
    expect(o2Cols[2].cards[0].orchLabel).toBe('O2');
  });
});
