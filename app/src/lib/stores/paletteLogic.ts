import type { CoreModel } from './coreLogic';
import { taskDotColor } from './workflowLogic';

export type PaletteFilter = 'semua' | 'chat' | 'workspace';

export interface PaletteItem {
  key: string;
  section: 'chat' | 'workspace';
  actionKind: 'orch' | 'worker' | 'project';
  targetId: number;
  title: string;
  meta: string;
  badge: string;
  dotColor: string;
  shortcut?: string;
}

export interface PaletteSections {
  chats: PaletteItem[];
  workspaces: PaletteItem[];
  flat: PaletteItem[];
}

export function cyclePaletteFilter(current: PaletteFilter): PaletteFilter {
  if (current === 'semua') return 'chat';
  if (current === 'chat') return 'workspace';
  return 'semua';
}

export function clampSelectedIndex(index: number, total: number): number {
  if (total <= 0) return -1;
  if (index < 0) return total - 1;
  if (index >= total) return 0;
  return index;
}

export function buildPaletteSections(
  model: CoreModel,
  activeProjectId: number | null,
  query: string,
  filter: PaletteFilter
): PaletteSections {
  const q = query.trim().toLowerCase();
  const projectMap = new Map(model.projects.map((p) => [p.id, p]));
  const orchMap = new Map(model.orchestrators.map((o) => [o.id, o]));
  const taskMap = new Map(model.tasks.map((t) => [t.id, t]));

  const allChats: PaletteItem[] = [];
  for (const orch of model.orchestrators) {
    const project = projectMap.get(orch.project_id);
    const title = orch.slug || `Orchestrator O${orch.number}`;
    const meta = `${project?.name ?? 'Project'} · O${orch.number} · ${orch.agent}`;
    allChats.push({
      key: `orch-${orch.id}`,
      section: 'chat',
      actionKind: 'orch',
      targetId: orch.id,
      title,
      meta,
      badge: `O${orch.number}`,
      dotColor:
        orch.pane_id != null && model.paneStates[orch.pane_id] === 'blocked'
          ? 'var(--amber)'
          : 'var(--status-ongoing)'
    });
  }

  for (const worker of model.workers) {
    const orch = orchMap.get(worker.orchestrator_id);
    const project = orch ? projectMap.get(orch.project_id) : undefined;
    const task = worker.task_id != null ? taskMap.get(worker.task_id) : undefined;
    const title = task?.title ?? `Worker #${worker.id} (${worker.agent})`;
    const meta = `${project?.name ?? 'Project'} · O${orch?.number ?? 1} · ${worker.agent}`;
    allChats.push({
      key: `worker-${worker.id}`,
      section: 'chat',
      actionKind: 'worker',
      targetId: worker.id,
      title,
      meta,
      badge: worker.status,
      dotColor: task ? taskDotColor(task.status) : taskDotColor('on_going')
    });
  }

  const allWorkspaces: PaletteItem[] = model.projects.map((p) => {
    const orchCount = model.orchestrators.filter((o) => o.project_id === p.id).length;
    return {
      key: `proj-${p.id}`,
      section: 'workspace',
      actionKind: 'project',
      targetId: p.id,
      title: p.name,
      meta: `${p.branch || 'main'} · ${orchCount} orchestrator`,
      badge: p.id === activeProjectId ? 'primary' : p.branch || 'main',
      dotColor: p.dirty ? 'var(--amber)' : 'var(--status-done)'
    };
  });

  const matches = (item: PaletteItem) =>
    !q ||
    item.title.toLowerCase().includes(q) ||
    item.meta.toLowerCase().includes(q) ||
    item.badge.toLowerCase().includes(q);

  const chats = filter === 'workspace' ? [] : allChats.filter(matches).slice(0, 9);
  chats.forEach((item, idx) => {
    if (idx < 9) item.shortcut = `Ctrl ${idx + 1}`;
  });
  const workspaces = filter === 'chat' ? [] : allWorkspaces.filter(matches);

  return {
    chats,
    workspaces,
    flat: [...chats, ...workspaces]
  };
}
