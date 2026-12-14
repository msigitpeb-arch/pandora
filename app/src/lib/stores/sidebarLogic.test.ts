import { describe, expect, it } from 'vitest';
import { createInitialCoreModel } from './coreLogic';
import {
  buildSidebarRows,
  formatRelativeAge,
  nextOrchNumber,
  slugifyBranchPreview
} from './sidebarLogic';

describe('sidebarLogic', () => {
  it('formats relative age and branch preview', () => {
    expect(formatRelativeAge(1000, 1000)).toBe('baru');
    expect(formatRelativeAge(1000, 1000 + 59)).toBe('baru');
    expect(formatRelativeAge(1000, 1000 + 12 * 60)).toBe('12m');
    expect(formatRelativeAge(1000, 1000 + 3 * 3600)).toBe('3j');
    expect(slugifyBranchPreview('Fitur Scraping!', 1)).toBe('pandora/or1-fitur-scraping');
    expect(slugifyBranchPreview('   ', 2)).toBe('pandora/or2-orch');
  });

  it('groups workers under orchestrator and hides them when folded', () => {
    const model = createInitialCoreModel();
    model.orchestrators = [
      {
        id: 1,
        project_id: 10,
        number: 1,
        slug: 'fitur-scraping',
        agent: 'claude',
        worktree_path: '/tmp/wt1',
        branch: 'pandora/or1-fitur-scraping',
        pane_id: 5,
        created_at: 1000
      }
    ];
    model.tasks = [
      {
        id: 3,
        orchestrator_id: 1,
        title: 'Test scraper',
        spec: '',
        agent: 'opencode',
        status: 'needs_you',
        created_at: 1000,
        updated_at: 1000
      }
    ];
    model.workers = [
      {
        id: 9,
        orchestrator_id: 1,
        task_id: 3,
        agent: 'opencode',
        pane_id: 7,
        status: 'running',
        created_at: 1000
      }
    ];

    const open = buildSidebarRows(model, 10, {}, { page: 'worker', orchId: 1, workerId: 9 }, 1600);
    expect(open.full).toHaveLength(2);
    expect(open.full[0].meta).toBe('O1 · claude · orchestrator');
    expect(open.full[1].badgeLabel).toBe('Needs you');
    expect(open.full[1].active).toBe(true);
    expect(open.mini).toHaveLength(2);

    const shut = buildSidebarRows(
      model,
      10,
      { 1: true },
      { page: 'chat', orchId: 1, workerId: null },
      1600
    );
    expect(shut.full).toHaveLength(1);
    expect(shut.full[0].meta).toBe('O1 · claude · 1 terminal');
    expect(shut.mini).toHaveLength(1);
    expect(nextOrchNumber(model.orchestrators, 10)).toBe(2);
  });

  it('uses orchestrator title, detects main branch, and marks working state', () => {
    const model = createInitialCoreModel();
    model.orchestrators = [
      {
        id: 2,
        project_id: 10,
        number: 2,
        slug: 'old-slug',
        title: 'Perbaiki login OAuth',
        agent: 'claude',
        open_in: 'chat',
        worktree_path: '/tmp/wt2',
        branch: 'main',
        pane_id: null,
        created_at: 1000
      }
    ];

    const res = buildSidebarRows(model, 10, {}, { page: 'chat', orchId: 2, workerId: null }, 1300, {
      2: 'working'
    });
    expect(res.full).toHaveLength(1);
    expect(res.full[0].title).toBe('Perbaiki login OAuth');
    expect(res.full[0].isMain).toBe(true);
    expect(res.full[0].working).toBe(true);
  });
});
