import type { CreateOrchOptions } from '$lib/stores/coreActions';

export type ChecklistStepId = 'prepare' | 'worktree' | 'open';
export type ChecklistStepStatus = 'pending' | 'running' | 'done' | 'failed';

export interface ChecklistStep {
  id: ChecklistStepId;
  label: string;
  status: ChecklistStepStatus;
  startedAtMs: number | null;
  finishedAtMs: number | null;
}

export interface PendingOrchInput {
  projectId: number;
  agent: string;
  title: string;
  opts: CreateOrchOptions;
}

export interface PendingOrchEntry {
  id: number;
  input: PendingOrchInput;
  steps: ChecklistStep[];
  error: string | null;
  orchId: number | null;
}

export function createPendingSteps(openIn: 'chat' | 'terminal', nowMs: number): ChecklistStep[] {
  return [
    {
      id: 'prepare',
      label: 'Siapkan',
      status: 'running',
      startedAtMs: nowMs,
      finishedAtMs: null
    },
    {
      id: 'worktree',
      label: 'Buat worktree',
      status: 'pending',
      startedAtMs: null,
      finishedAtMs: null
    },
    {
      id: 'open',
      label: openIn === 'chat' ? 'Buka chat' : 'Buka terminal',
      status: 'pending',
      startedAtMs: null,
      finishedAtMs: null
    }
  ];
}

export function advancePendingStep(
  steps: ChecklistStep[],
  completedId: ChecklistStepId,
  nowMs: number
): ChecklistStep[] {
  const idx = steps.findIndex((s) => s.id === completedId);
  if (idx < 0) return steps;
  return steps.map((step, i) => {
    if (i === idx) {
      return {
        ...step,
        status: 'done',
        startedAtMs: step.startedAtMs ?? nowMs,
        finishedAtMs: nowMs
      };
    }
    if (i === idx + 1 && step.status === 'pending') {
      return { ...step, status: 'running', startedAtMs: nowMs, finishedAtMs: null };
    }
    return step;
  });
}

export function failPendingStep(steps: ChecklistStep[], nowMs: number): ChecklistStep[] {
  const targetIdx = steps.findIndex((s) => s.status === 'running');
  const idx = targetIdx >= 0 ? targetIdx : steps.findIndex((s) => s.status !== 'done');
  if (idx < 0) return steps;
  return steps.map((step, i) =>
    i === idx
      ? {
          ...step,
          status: 'failed',
          startedAtMs: step.startedAtMs ?? nowMs,
          finishedAtMs: nowMs
        }
      : step
  );
}

export function formatStepSeconds(step: ChecklistStep, nowMs: number): string {
  if (step.status === 'pending' || step.startedAtMs == null) return '';
  const end = step.finishedAtMs ?? nowMs;
  const secs = Math.max(0, Math.floor((end - step.startedAtMs) / 1000));
  return `${secs} dtk`;
}
