import { describe, expect, it } from 'vitest';
import {
  advancePendingStep,
  createPendingSteps,
  failPendingStep,
  formatStepSeconds
} from './pendingOrchLogic';

describe('pendingOrchLogic', () => {
  it('creates initial steps for chat and terminal modes', () => {
    const chatSteps = createPendingSteps('chat', 1000);
    expect(chatSteps.map((s) => [s.id, s.label, s.status])).toEqual([
      ['prepare', 'Siapkan', 'running'],
      ['worktree', 'Buat worktree', 'pending'],
      ['open', 'Buka chat', 'pending']
    ]);

    const termSteps = createPendingSteps('terminal', 1000);
    expect(termSteps[2].label).toBe('Buka terminal');
  });

  it('advances steps through prepare -> worktree -> open -> done', () => {
    let steps = createPendingSteps('chat', 1000);
    steps = advancePendingStep(steps, 'prepare', 1200);
    expect(steps.map((s) => s.status)).toEqual(['done', 'running', 'pending']);
    expect(steps[0].finishedAtMs).toBe(1200);
    expect(steps[1].startedAtMs).toBe(1200);

    steps = advancePendingStep(steps, 'worktree', 3500);
    expect(steps.map((s) => s.status)).toEqual(['done', 'done', 'running']);
    expect(steps[1].finishedAtMs).toBe(3500);
    expect(steps[2].startedAtMs).toBe(3500);

    steps = advancePendingStep(steps, 'open', 4100);
    expect(steps.map((s) => s.status)).toEqual(['done', 'done', 'done']);
    expect(steps[2].finishedAtMs).toBe(4100);
  });

  it('marks the active running step as failed', () => {
    let steps = createPendingSteps('chat', 1000);
    steps = advancePendingStep(steps, 'prepare', 1100);
    steps = failPendingStep(steps, 2500);
    expect(steps.map((s) => s.status)).toEqual(['done', 'failed', 'pending']);
    expect(steps[1].finishedAtMs).toBe(2500);
  });

  it('formats elapsed seconds for running/done/failed steps and hides pending', () => {
    let steps = createPendingSteps('chat', 1000);
    expect(formatStepSeconds(steps[0], 3200)).toBe('2 dtk');
    expect(formatStepSeconds(steps[1], 3200)).toBe('');

    steps = advancePendingStep(steps, 'prepare', 2900);
    expect(formatStepSeconds(steps[0], 9000)).toBe('1 dtk');
    expect(formatStepSeconds(steps[1], 4900)).toBe('2 dtk');
  });
});
