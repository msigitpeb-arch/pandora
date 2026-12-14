import { hasTauriRuntime } from '$lib/ipc/client';
import {
  formatClockTime,
  type AgentInfo,
  type CoreModel,
  type NotificationItem
} from './coreLogic';
import { taskDotColor } from './workflowLogic';

export interface ActiveWorkspaceRow {
  key: string;
  kind: 'orch' | 'project';
  projectId: number;
  orchId: number | null;
  projectName: string;
  meta: string;
  termCount: number;
  dotColor: string;
}

export interface AttentionRow {
  taskId: number;
  orchestratorId: number;
  workerId: number | null;
  title: string;
  meta: string;
  actionLabel: 'Balas' | 'Review';
  dotColor: string;
  kind: 'needs_you' | 'review';
}

export interface NotificationRow {
  id: number;
  title: string;
  meta: string;
  read: boolean;
  needsAction: boolean;
  actionLabel: string;
  dotColor: string;
  orchestratorId: number | null;
  paneId: number | null;
  taskId: number | null;
  kind: string;
}

export function formatHomeDate(date = new Date()): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      weekday: 'long',
      day: 'numeric',
      month: 'long'
    }).format(date);
  } catch {
    return date.toDateString();
  }
}

function resolveOrchDotStatus(
  orch: CoreModel['orchestrators'][number],
  workers: CoreModel['workers'],
  tasks: CoreModel['tasks'],
  paneStates: CoreModel['paneStates'],
  termCount: number
): string {
  const hasBlockedPane =
    (orch.pane_id != null && paneStates[orch.pane_id] === 'blocked') ||
    workers.some((w) => w.pane_id != null && paneStates[w.pane_id] === 'blocked');
  if (tasks.some((t) => t.status === 'needs_you') || hasBlockedPane) return 'needs_you';
  if (tasks.some((t) => t.status === 'review')) return 'review';
  if (tasks.some((t) => t.status === 'on_going') || termCount > 0) return 'on_going';
  return 'ready';
}

function buildOrchWorkspaceRow(
  orch: CoreModel['orchestrators'][number],
  model: CoreModel,
  projectName: string
): ActiveWorkspaceRow {
  const workers = model.workers.filter((w) => w.orchestrator_id === orch.id);
  const termCount =
    (orch.pane_id != null ? 1 : 0) + workers.filter((w) => w.pane_id != null).length;
  const tasks = model.tasks.filter((t) => t.orchestrator_id === orch.id);
  const dotStatus = resolveOrchDotStatus(orch, workers, tasks, model.paneStates, termCount);
  return {
    key: `orch-${orch.id}`,
    kind: 'orch',
    projectId: orch.project_id,
    orchId: orch.id,
    projectName,
    meta: `O${orch.number} · ${orch.agent} · ${termCount} terminal`,
    termCount,
    dotColor: taskDotColor(dotStatus)
  };
}

export function buildActiveWorkspaces(model: CoreModel): ActiveWorkspaceRow[] {
  const projectMap = new Map(model.projects.map((p) => [p.id, p]));
  const rows: ActiveWorkspaceRow[] = [];
  const coveredProjects = new Set<number>();

  for (const orch of model.orchestrators) {
    coveredProjects.add(orch.project_id);
    const projectName = projectMap.get(orch.project_id)?.name ?? `Project #${orch.project_id}`;
    rows.push(buildOrchWorkspaceRow(orch, model, projectName));
  }

  for (const project of model.projects) {
    if (coveredProjects.has(project.id)) continue;
    rows.push({
      key: `proj-${project.id}`,
      kind: 'project',
      projectId: project.id,
      orchId: null,
      projectName: project.name,
      meta: `${project.branch || 'main'} · 0 terminal`,
      termCount: 0,
      dotColor: 'var(--status-ready)'
    });
  }

  return rows;
}

export function buildAttentionItems(model: CoreModel): AttentionRow[] {
  const projectMap = new Map(model.projects.map((p) => [p.id, p]));
  const orchMap = new Map(model.orchestrators.map((o) => [o.id, o]));
  const workerByTask = new Map(
    model.workers.filter((w) => w.task_id != null).map((w) => [w.task_id as number, w])
  );

  const items: AttentionRow[] = [];
  for (const task of model.tasks) {
    if (task.status !== 'needs_you' && task.status !== 'review') continue;
    const orch = orchMap.get(task.orchestrator_id);
    const project = orch ? projectMap.get(orch.project_id) : undefined;
    const worker = workerByTask.get(task.id);
    const isNeeds = task.status === 'needs_you';
    items.push({
      taskId: task.id,
      orchestratorId: task.orchestrator_id,
      workerId: worker?.id ?? null,
      title: task.title,
      meta: `${project?.name ?? 'Project'} · O${orch?.number ?? 1} · T${task.id}`,
      actionLabel: isNeeds ? 'Balas' : 'Review',
      dotColor: taskDotColor(task.status),
      kind: isNeeds ? 'needs_you' : 'review'
    });
  }

  return items.sort((a, b) =>
    a.kind === b.kind ? a.taskId - b.taskId : a.kind === 'needs_you' ? -1 : 1
  );
}

export function isActionNotification(item: NotificationItem): boolean {
  const kind = item.kind.toLowerCase();
  if (
    kind === 'needs_you' ||
    kind === 'permission' ||
    kind === 'question' ||
    kind === 'escalation' ||
    kind === 'review' ||
    kind === 'handoff_timeout'
  ) {
    return true;
  }
  const act = item.action?.toLowerCase() ?? '';
  return act === 'balas' || act === 'review';
}

export function buildNotificationRows(
  model: CoreModel,
  filter: 'all' | 'action'
): NotificationRow[] {
  const projectMap = new Map(model.projects.map((p) => [p.id, p]));
  const orchMap = new Map(model.orchestrators.map((o) => [o.id, o]));

  return model.notifications
    .map((n) => {
      const needsAction = isActionNotification(n);
      const orch = n.orchestrator_id != null ? orchMap.get(n.orchestrator_id) : undefined;
      const project = orch ? projectMap.get(orch.project_id) : undefined;
      const where = orch ? `${project?.name ?? 'Project'} · O${orch.number}` : n.kind;
      const dotStatus =
        n.kind === 'review'
          ? 'review'
          : needsAction
            ? 'needs_you'
            : n.kind === 'done'
              ? 'done'
              : 'on_going';
      return {
        id: n.id,
        title: n.title,
        meta: `${formatClockTime(n.created_at)} · ${where}`,
        read: n.read,
        needsAction,
        actionLabel: n.action || (n.kind === 'review' ? 'Review' : needsAction ? 'Balas' : 'Lihat'),
        dotColor: taskDotColor(dotStatus),
        orchestratorId: n.orchestrator_id,
        paneId: n.pane_id,
        taskId: n.task_id,
        kind: n.kind
      };
    })
    .filter((row) => (filter === 'action' ? row.needsAction : true));
}

export function findMissingDefaultAgent(
  agents: AgentInfo[],
  defaultAgent: string | null
): AgentInfo | null {
  if (agents.length === 0) return null;
  if (defaultAgent) {
    const match = agents.find((a) => a.id === defaultAgent);
    return match && !match.installed ? match : null;
  }
  return agents.every((a) => !a.installed) ? agents[0] : null;
}

export async function notifyOsIfBlurred(item: NotificationItem): Promise<boolean> {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') return false;
  let focused = typeof document !== 'undefined' ? document.hasFocus() : true;
  if (hasTauriRuntime()) {
    try {
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      focused = await getCurrentWindow().isFocused();
    } catch {
      // Fallback to document focus state
    }
  }
  if (focused) return false;
  try {
    if (Notification.permission === 'default') {
      await Notification.requestPermission();
    }
    if (Notification.permission === 'granted') {
      new Notification('Pandora', { body: item.title });
      return true;
    }
  } catch {
    // Ignore unsupported web notification contexts
  }
  return false;
}
