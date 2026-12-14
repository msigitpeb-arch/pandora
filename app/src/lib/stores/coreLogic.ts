import type { CoreEvent, CoreStatus } from '$lib/ipc/client';
import type { ProjectChangedEventData, SessionState } from '$lib/ipc/types';

export type PageId =
  | 'home'
  | 'chat'
  | 'worker'
  | 'shell'
  | 'pending'
  | 'flow'
  | 'notif'
  | 'skills'
  | 'agents'
  | 'settings';

export type ConnectionState = 'connecting' | 'connected' | 'restarting' | 'disconnected';

export interface ProjectInfo {
  id: number;
  path: string;
  name: string;
  created_at: number;
  branch: string;
  dirty: boolean;
}

export interface Orchestrator {
  id: number;
  project_id: number;
  number: number;
  slug: string | null;
  title?: string | null;
  agent: string;
  open_in?: 'chat' | 'terminal';
  worktree_path: string | null;
  branch: string | null;
  pane_id: number | null;
  created_at: number;
}

export interface TaskItem {
  id: number;
  orchestrator_id: number;
  title: string;
  spec: string;
  agent: string | null;
  status: string;
  created_at: number;
  updated_at: number;
}

export interface PaneInfo {
  id: number;
  command: string;
  args: string[];
  cwd: string;
  cols: number;
  rows: number;
  status: 'running' | { exited: { code: number | null } };
}

export interface NotificationItem {
  id: number;
  kind: string;
  orchestrator_id: number | null;
  pane_id: number | null;
  task_id: number | null;
  title: string;
  action: string | null;
  read: boolean;
  created_at: number;
}

export interface AgentChatModel {
  id: string;
  name: string;
}

export interface AgentChatInfo {
  protocol: 'acp' | 'claude_stream';
  models: AgentChatModel[];
  effort_values?: AgentChatModel[];
  ack_required: boolean;
  ack: boolean;
}

export interface AgentInfo {
  id: string;
  name: string;
  verified: boolean;
  docs_url?: string;
  installed: boolean;
  version: string | null;
  matches: boolean;
  structured?: boolean;
  models_flag?: boolean;
  effort_values?: string[];
  chat?: AgentChatInfo | null;
}

export interface WorkerRecord {
  id: number;
  orchestrator_id: number;
  task_id: number | null;
  agent: string;
  pane_id: number | null;
  status: string;
  created_at: number;
}

export interface CoreModel {
  connection: ConnectionState;
  status: CoreStatus | null;
  envChanged: boolean;
  restarted: boolean;
  error: string;
  projects: ProjectInfo[];
  orchestrators: Orchestrator[];
  tasks: TaskItem[];
  workers: WorkerRecord[];
  panes: PaneInfo[];
  paneStates: Record<number, string>;
  notifications: NotificationItem[];
  agents: AgentInfo[];
}

export function createInitialCoreModel(): CoreModel {
  return {
    connection: 'connecting',
    status: null,
    envChanged: false,
    restarted: false,
    error: '',
    projects: [],
    orchestrators: [],
    tasks: [],
    workers: [],
    panes: [],
    paneStates: {},
    notifications: [],
    agents: []
  };
}

export function formatClockTime(unixSecs: number): string {
  if (!Number.isFinite(unixSecs) || unixSecs <= 0) return '--:--';
  const d = new Date(unixSecs * 1000);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export interface WorkerSummary {
  ongoing: number;
  needs: number;
  review: number;
  text: string;
}

export function computeWorkerSummary(
  model: CoreModel,
  sessionStates?: Record<number, SessionState>
): WorkerSummary {
  let ongoing = 0;
  let needs = 0;
  let review = 0;
  for (const t of model.tasks) {
    if (t.status === 'on_going') ongoing += 1;
    else if (t.status === 'needs_you') needs += 1;
    else if (t.status === 'review') review += 1;
  }
  const livePaneIds = new Set(model.panes.filter((p) => p.status === 'running').map((p) => p.id));
  for (const o of model.orchestrators) {
    if (o.open_in === 'chat') {
      const st = sessionStates?.[o.id];
      if (st === 'working' || st === 'starting') ongoing += 1;
      else if (st === 'blocked') needs += 1;
      continue;
    }
    if (o.pane_id != null && livePaneIds.has(o.pane_id)) ongoing += 1;
  }
  const blockedPanes = Object.values(model.paneStates).filter((s) => s === 'blocked').length;
  needs = Math.max(needs, blockedPanes);
  return {
    ongoing,
    needs,
    review,
    text: `${ongoing} jalan · ${needs} needs you · ${review} review`
  };
}

export function hasUnreadAlerts(model: CoreModel): boolean {
  if (model.notifications.some((n) => !n.read)) return true;
  return model.tasks.some((t) => t.status === 'needs_you' || t.status === 'review');
}

function applyOrchChanged(model: CoreModel, raw: unknown): CoreModel {
  const orch = raw as Orchestrator | undefined;
  if (!orch || typeof orch.id !== 'number') return model;
  const exists = model.orchestrators.some((o) => o.id === orch.id);
  return {
    ...model,
    orchestrators: exists
      ? model.orchestrators.map((o) => (o.id === orch.id ? orch : o))
      : [...model.orchestrators, orch]
  };
}

export function applyCoreEvent(model: CoreModel, ev: CoreEvent): CoreModel {
  switch (ev.topic) {
    case 'core_started':
      return {
        ...model,
        connection: 'connected',
        restarted: Boolean(ev.data.after_restart),
        envChanged: false,
        error: ''
      };
    case 'core_disconnected':
      return { ...model, connection: 'disconnected' };
    case 'env_changed':
      return { ...model, envChanged: true };
    case 'status_changed': {
      const paneId = Number(ev.data.pane_id);
      const state = typeof ev.data.state === 'string' ? ev.data.state : '';
      if (!Number.isFinite(paneId) || !state) return model;
      return { ...model, paneStates: { ...model.paneStates, [paneId]: state } };
    }
    case 'task_changed': {
      const taskId = Number(ev.data.task_id);
      const status = typeof ev.data.status === 'string' ? ev.data.status : '';
      if (!Number.isFinite(taskId) || !status) return model;
      return {
        ...model,
        tasks: model.tasks.map((t) => (t.id === taskId ? { ...t, status } : t))
      };
    }
    case 'notification': {
      const item = ev.data as unknown as NotificationItem;
      if (typeof item.id !== 'number' || model.notifications.some((n) => n.id === item.id)) {
        return model;
      }
      return { ...model, notifications: [{ ...item, read: false }, ...model.notifications] };
    }
    case 'orch_changed':
      return applyOrchChanged(model, ev.data.orchestrator);
    default:
      return model;
  }
}

export function parseProjectChangedEvent(ev: CoreEvent): ProjectChangedEventData | null {
  if (ev.topic !== 'project_changed') return null;
  const projectId = ev.data.project_id;
  const change = ev.data.change;
  if (typeof projectId !== 'number' || !Number.isFinite(projectId)) return null;
  if (change !== 'added' && change !== 'removed') return null;
  return { project_id: projectId, change };
}
