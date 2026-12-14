import { describe, expect, it } from 'vitest';
import {
  applyCoreEvent,
  computeWorkerSummary,
  createInitialCoreModel,
  formatClockTime,
  hasUnreadAlerts,
  parseProjectChangedEvent
} from './coreLogic';

describe('coreLogic', () => {
  it('formats unix seconds into HH:MM clock time', () => {
    const sample = new Date(2026, 11, 13, 9, 5, 0).getTime() / 1000;
    expect(formatClockTime(sample)).toBe('09:05');
    expect(formatClockTime(0)).toBe('--:--');
  });

  it('computes worker summary from tasks and blocked panes', () => {
    const model = createInitialCoreModel();
    model.tasks = [
      {
        id: 1,
        orchestrator_id: 1,
        title: 'Parser',
        spec: '',
        agent: 'agy',
        status: 'on_going',
        created_at: 1,
        updated_at: 1
      },
      {
        id: 2,
        orchestrator_id: 1,
        title: 'Template',
        spec: '',
        agent: 'claude',
        status: 'review',
        created_at: 1,
        updated_at: 1
      }
    ];
    model.paneStates = { 7: 'blocked' };
    expect(computeWorkerSummary(model)).toEqual({
      ongoing: 1,
      needs: 1,
      review: 1,
      text: '1 jalan · 1 needs you · 1 review'
    });
  });

  it('counts orchestrators with live running panes in ongoing summary', () => {
    const model = createInitialCoreModel();
    model.orchestrators = [
      {
        id: 1,
        project_id: 1,
        number: 1,
        slug: 'fitur-a',
        agent: 'claude',
        worktree_path: null,
        branch: null,
        pane_id: 5,
        created_at: 1
      }
    ];
    model.panes = [
      { id: 5, command: 'claude', args: [], cwd: '.', cols: 80, rows: 24, status: 'running' }
    ];
    expect(computeWorkerSummary(model).text).toBe('1 jalan · 0 needs you · 0 review');
  });

  it('does not count orchestrators without a live pane', () => {
    const model = createInitialCoreModel();
    model.orchestrators = [
      {
        id: 1,
        project_id: 1,
        number: 1,
        slug: 'fitur-a',
        agent: 'claude',
        worktree_path: null,
        branch: null,
        pane_id: null,
        created_at: 1
      },
      {
        id: 2,
        project_id: 1,
        number: 2,
        slug: 'fitur-b',
        agent: 'claude',
        worktree_path: null,
        branch: null,
        pane_id: 8,
        created_at: 2
      }
    ];
    model.panes = [
      {
        id: 8,
        command: 'claude',
        args: [],
        cwd: '.',
        cols: 80,
        rows: 24,
        status: { exited: { code: 0 } }
      }
    ];
    expect(computeWorkerSummary(model).text).toBe('0 jalan · 0 needs you · 0 review');
  });

  it('applies core events immutably', () => {
    let model = createInitialCoreModel();
    model = applyCoreEvent(model, { v: 1, topic: 'env_changed', data: { keys: ['PATH'] } });
    expect(model.envChanged).toBe(true);

    model = applyCoreEvent(model, {
      v: 1,
      topic: 'core_started',
      data: { after_restart: true }
    });
    expect(model.connection).toBe('connected');
    expect(model.restarted).toBe(true);
    expect(model.envChanged).toBe(false);

    model = applyCoreEvent(model, {
      v: 1,
      topic: 'notification',
      data: { id: 10, kind: 'question', title: 'Worker 1 bertanya', read: false }
    });
    expect(hasUnreadAlerts(model)).toBe(true);
  });

  it('parses project_changed events and rejects invalid payloads', () => {
    expect(
      parseProjectChangedEvent({
        v: 1,
        topic: 'project_changed',
        data: { project_id: 7, change: 'added' }
      })
    ).toEqual({ project_id: 7, change: 'added' });

    expect(
      parseProjectChangedEvent({
        v: 1,
        topic: 'project_changed',
        data: { project_id: 7, change: 'removed' }
      })
    ).toEqual({ project_id: 7, change: 'removed' });

    expect(
      parseProjectChangedEvent({
        v: 1,
        topic: 'project_changed',
        data: { project_id: '7', change: 'added' }
      })
    ).toBeNull();

    expect(
      parseProjectChangedEvent({
        v: 1,
        topic: 'task_changed',
        data: { project_id: 7, change: 'added' }
      })
    ).toBeNull();
  });
});
