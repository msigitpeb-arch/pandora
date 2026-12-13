import type { Orchestrator, TaskItem, WorkerRecord } from './coreLogic';

export type WorkflowColumnKey = 'ready' | 'on_going' | 'review' | 'done';

export interface WorkflowColumnMeta {
  key: WorkflowColumnKey;
  title: string;
  color: string;
}

export interface WorkflowCard {
  id: number;
  orchestratorId: number;
  workerId: number | null;
  title: string;
  taskLabel: string;
  orchLabel: string;
  status: string;
  dotColor: string;
  needsYou: boolean;
  failed: boolean;
  lastLine: string;
}

export interface WorkflowColumnData extends WorkflowColumnMeta {
  cards: WorkflowCard[];
}

export const WORKFLOW_COLUMNS: readonly WorkflowColumnMeta[] = [
  { key: 'ready', title: 'Ready', color: 'var(--status-ready)' },
  { key: 'on_going', title: 'On going', color: 'var(--status-ongoing)' },
  { key: 'review', title: 'Review', color: 'var(--status-review)' },
  { key: 'done', title: 'Done', color: 'var(--status-done)' }
];

export function columnForTaskStatus(status: string): WorkflowColumnKey {
  if (status === 'ready') return 'ready';
  if (status === 'review') return 'review';
  if (status === 'done') return 'done';
  return 'on_going';
}

export function taskDotColor(status: string): string {
  switch (status) {
    case 'needs_you':
      return 'var(--amber)';
    case 'on_going':
      return 'var(--status-ongoing)';
    case 'review':
      return 'var(--status-review)';
    case 'done':
      return 'var(--status-done)';
    case 'failed':
      return 'var(--red)';
    default:
      return 'var(--status-ready)';
  }
}

export function buildWorkflowColumns(
  tasks: TaskItem[],
  orchestrators: Orchestrator[],
  workers: WorkerRecord[],
  projectId: number | null,
  filterOrchId: number | null,
  taskOutputs: Record<number, string> = {}
): WorkflowColumnData[] {
  const projectOrchs =
    projectId == null ? orchestrators : orchestrators.filter((o) => o.project_id === projectId);
  const orchMap = new Map(projectOrchs.map((o) => [o.id, o]));
  const workerByTask = new Map<number, WorkerRecord>();
  for (const worker of workers) {
    if (worker.task_id != null) workerByTask.set(worker.task_id, worker);
  }

  const buckets: Record<WorkflowColumnKey, WorkflowCard[]> = {
    ready: [],
    on_going: [],
    review: [],
    done: []
  };

  for (const task of tasks) {
    const orch = orchMap.get(task.orchestrator_id);
    if (!orch) continue;
    if (filterOrchId != null && task.orchestrator_id !== filterOrchId) continue;
    const worker = workerByTask.get(task.id) ?? null;
    const agent = task.agent ?? worker?.agent ?? orch.agent;
    const output = taskOutputs[task.id]?.trim() || task.spec.trim() || 'Belum ada output';
    buckets[columnForTaskStatus(task.status)].push({
      id: task.id,
      orchestratorId: task.orchestrator_id,
      workerId: worker?.id ?? null,
      title: task.title,
      taskLabel: `T${task.id} · ${agent}`,
      orchLabel: `O${orch.number}`,
      status: task.status,
      dotColor: taskDotColor(task.status),
      needsYou: task.status === 'needs_you',
      failed: task.status === 'failed',
      lastLine: output
    });
  }

  return WORKFLOW_COLUMNS.map((col) => ({
    ...col,
    cards: buckets[col.key]
  }));
}
