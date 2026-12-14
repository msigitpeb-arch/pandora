import { open as openDialog } from '@tauri-apps/plugin-dialog';
import { coreCall, hasTauriRuntime } from '$lib/ipc/client';
import type {
  DiscoveredWorktreesResponse,
  SwitchSessionAgentParams,
  SwitchSessionAgentResponse
} from '$lib/ipc/types';
import type {
  AgentInfo,
  NotificationItem,
  Orchestrator,
  PaneInfo,
  ProjectInfo,
  TaskItem,
  WorkerRecord
} from './coreLogic';

export interface SnapshotData {
  projects: ProjectInfo[];
  orchestrators: Orchestrator[];
  tasks: TaskItem[];
  workers: WorkerRecord[];
  panes: PaneInfo[];
  notifications: NotificationItem[];
  agents: AgentInfo[];
}

export async function fetchSnapshot(): Promise<SnapshotData> {
  const [projects, panes, agents, notifications] = await Promise.all([
    coreCall<ProjectInfo[]>('project.list'),
    coreCall<PaneInfo[]>('pane.list'),
    coreCall<AgentInfo[]>('agent.list'),
    coreCall<NotificationItem[]>('notification.list', { unread_only: false, limit: 100 })
  ]);
  const orchGroups = await Promise.all(
    projects.map((p) => coreCall<Orchestrator[]>('orch.list', { project_id: p.id }))
  );
  const orchestrators = orchGroups.flat();
  const [taskGroups, workerGroups] = await Promise.all([
    Promise.all(
      orchestrators.map((o) => coreCall<TaskItem[]>('task.list', { orchestrator_id: o.id }))
    ),
    Promise.all(
      orchestrators.map((o) => coreCall<WorkerRecord[]>('worker.list', { orchestrator_id: o.id }))
    )
  ]);
  return {
    projects,
    orchestrators,
    tasks: taskGroups.flat(),
    workers: workerGroups.flat(),
    panes,
    notifications,
    agents
  };
}

export interface ProjectBranches {
  branches: string[];
  current: string;
}

export async function fetchProjectBranches(projectId: number): Promise<ProjectBranches> {
  return coreCall<ProjectBranches>('project.branches', { project_id: projectId });
}

export async function fetchBranchOptions(
  projectId: number,
  fallbackBranch: string
): Promise<{ branches: string[]; current: string }> {
  try {
    const res = await fetchProjectBranches(projectId);
    const branches = res.branches.length > 0 ? res.branches : [res.current || fallbackBranch];
    return { branches, current: res.current || branches[0] };
  } catch {
    return { branches: [fallbackBranch], current: fallbackBranch };
  }
}

export async function pickFolder(): Promise<string | null> {
  if (!hasTauriRuntime()) return null;
  const selected = await openDialog({ directory: true, multiple: false });
  return typeof selected === 'string' && selected ? selected : null;
}

export async function addProject(path: string, name?: string): Promise<ProjectInfo> {
  return coreCall<ProjectInfo>('project.add', {
    path,
    name: name?.trim() ? name.trim() : null
  });
}

export async function cloneProject(
  url: string,
  parentDir: string,
  name?: string
): Promise<ProjectInfo> {
  return coreCall<ProjectInfo>('project.clone', {
    url: url.trim(),
    parent_dir: parentDir.trim(),
    name: name?.trim() ? name.trim() : null
  });
}

export async function createProject(parentDir: string, name: string): Promise<ProjectInfo> {
  return coreCall<ProjectInfo>('project.create', {
    parent_dir: parentDir.trim(),
    name: name.trim()
  });
}

export interface CreateOrchOptions {
  base?: string;
  openIn?: 'chat' | 'terminal';
  model?: string;
  effort?: string;
  titleAuto?: boolean;
}

function buildCreateOrchPayload(
  projectId: number,
  agent: string,
  title: string,
  opts: CreateOrchOptions
): Record<string, unknown> {
  const openIn = opts.openIn ?? 'terminal';
  const payload: Record<string, unknown> = {
    project_id: projectId,
    agent,
    title,
    base: opts.base?.trim() ? opts.base.trim() : null,
    start: false,
    open_in: openIn
  };
  if (opts.titleAuto) payload.title_auto = true;
  if (opts.model?.trim()) payload.model = opts.model.trim();
  if (opts.effort?.trim()) payload.effort = opts.effort.trim();
  return payload;
}

export async function createOrchestrator(
  projectId: number,
  agent: string,
  title: string,
  installed: boolean,
  opts: CreateOrchOptions = {},
  hooks: { onSent?: () => void; onCreated?: () => void } = {}
): Promise<Orchestrator> {
  const openIn = opts.openIn ?? 'terminal';
  const pending = coreCall<Orchestrator>(
    'orch.create',
    buildCreateOrchPayload(projectId, agent, title, opts)
  );
  hooks.onSent?.();
  const orch = await pending;
  hooks.onCreated?.();
  if (installed && openIn === 'terminal') {
    try {
      await coreCall('orch.start', { orchestrator_id: orch.id });
    } catch {
      // Keep created worktree even if agent fails to launch
    }
  }
  return orch;
}

export async function startOrchPane(orchId: number): Promise<void> {
  await coreCall('orch.start', { orchestrator_id: orchId });
}

export async function spawnShellPane(orchestratorId: number): Promise<number> {
  const res = await coreCall<{ id: number }>('pane.spawn', { orchestrator_id: orchestratorId });
  return res.id;
}

export async function killPane(paneId: number): Promise<void> {
  if (!hasTauriRuntime()) return;
  await coreCall('pane.kill', { id: paneId });
}

export async function createTask(
  orchestratorId: number,
  title: string,
  spec: string,
  agent: string | null
): Promise<TaskItem> {
  return coreCall<TaskItem>('task.create', {
    orchestrator_id: orchestratorId,
    title,
    spec,
    agent
  });
}

export async function dispatchTask(taskId: number, agent: string | null = null): Promise<void> {
  await coreCall('task.dispatch', { task_id: taskId, agent });
}

export async function setTaskStatus(taskId: number, status: string): Promise<void> {
  await coreCall('task.set_status', { task_id: taskId, status });
}

export async function markNotificationsRead(ids: number[]): Promise<void> {
  if (!hasTauriRuntime()) return;
  await coreCall('notification.mark_read', { ids });
}

export async function switchSessionAgent(
  params: SwitchSessionAgentParams
): Promise<SwitchSessionAgentResponse> {
  return coreCall<SwitchSessionAgentResponse>('session.switch_agent', { ...params });
}

export async function loadDiscoveredWorktrees(
  projectId: number
): Promise<DiscoveredWorktreesResponse> {
  return coreCall<DiscoveredWorktreesResponse>('project.discovered_worktrees', {
    project_id: projectId
  });
}

export async function removeProject(projectId: number): Promise<void> {
  await coreCall('project.remove', { id: projectId });
}

export async function loadShowDiscoveredSetting(
  projectId: number
): Promise<'hidden' | 'shown' | null> {
  if (!hasTauriRuntime()) return null;
  try {
    const res = await coreCall<{ value: unknown }>('setting.get', {
      key: `project.${projectId}.show_discovered`
    });
    if (res.value === 'hidden' || res.value === 'shown') return res.value;
  } catch {
    // Setting not set yet
  }
  return null;
}

export async function saveShowDiscoveredSetting(
  projectId: number,
  value: 'hidden' | 'shown'
): Promise<void> {
  if (!hasTauriRuntime()) return;
  await coreCall('setting.set', {
    key: `project.${projectId}.show_discovered`,
    value
  });
}
