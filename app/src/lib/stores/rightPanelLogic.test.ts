import { describe, expect, it } from 'vitest';
import type { TaskItem, WorkerRecord } from './coreLogic';
import {
  buildFileTreeRows,
  buildOrchTaskRows,
  clampRightPanelWidth,
  visibleTreeRows
} from './rightPanelLogic';

describe('rightPanelLogic', () => {
  it('builds sorted folder-first file tree and respects collapsed folders', () => {
    const rows = buildFileTreeRows(['Cargo.toml', 'src/routes/auth.rs', 'src/lib.rs']);
    expect(rows.map((r) => [r.path, r.isDir, r.depth])).toEqual([
      ['src', true, 0],
      ['src/routes', true, 1],
      ['src/routes/auth.rs', false, 2],
      ['src/lib.rs', false, 1],
      ['Cargo.toml', false, 0]
    ]);
    const collapsed = visibleTreeRows(rows, { 'src/routes': true });
    expect(collapsed.map((r) => r.path)).toEqual(['src', 'src/routes', 'src/lib.rs', 'Cargo.toml']);
  });

  it('filters tasks to active orchestrator and resolves linked worker ids', () => {
    const tasks: TaskItem[] = [
      {
        id: 1,
        orchestrator_id: 10,
        title: 'Task O1',
        spec: '',
        agent: 'claude',
        status: 'needs_you',
        created_at: 1,
        updated_at: 1
      },
      {
        id: 2,
        orchestrator_id: 11,
        title: 'Task O2',
        spec: '',
        agent: 'agy',
        status: 'ready',
        created_at: 2,
        updated_at: 2
      }
    ];
    const workers: WorkerRecord[] = [
      {
        id: 50,
        orchestrator_id: 10,
        task_id: 1,
        agent: 'claude',
        pane_id: 4,
        status: 'blocked',
        created_at: 1
      }
    ];
    const res = buildOrchTaskRows(tasks, workers, 10);
    expect(res).toHaveLength(1);
    expect(res[0]).toMatchObject({
      id: 1,
      statusLabel: 'Needs you',
      workerId: 50
    });
  });

  it('clamps right panel width between 260 and 560', () => {
    expect(clampRightPanelWidth(120)).toBe(260);
    expect(clampRightPanelWidth(340)).toBe(340);
    expect(clampRightPanelWidth(900)).toBe(560);
    expect(clampRightPanelWidth(Number.NaN)).toBe(340);
  });
});
