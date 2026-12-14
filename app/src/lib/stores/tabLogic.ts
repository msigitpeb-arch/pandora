import type {
  AgentInfo,
  CoreModel,
  Orchestrator,
  PaneInfo,
  TaskItem,
  WorkerRecord
} from './coreLogic';
import { AGENT_DISPLAY_NAMES } from './sidebarLogic';

export type TabKind = 'orch' | 'worker' | 'shell' | 'pending';

export interface PendingTabMeta {
  label: string;
  agent?: string;
  working: boolean;
}

export interface TabRef {
  kind: TabKind;
  id: number;
}

export interface TabView {
  key: string;
  kind: TabKind;
  id: number;
  label: string;
  active: boolean;
  agent?: string;
  working?: boolean;
  asking?: boolean;
}

export function tabKey(ref: TabRef): string {
  return `${ref.kind}-${ref.id}`;
}

export function reorderTabs<T>(tabs: T[], fromIndex: number, toIndex: number): T[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= tabs.length ||
    toIndex >= tabs.length
  ) {
    return tabs;
  }
  const next = [...tabs];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

export function tabOrderStorageKey(windowId = 'main'): string {
  return `pandora.tabOrder.${windowId || 'main'}`;
}

export function loadTabOrder(
  storage: Pick<Storage, 'getItem'> | null | undefined,
  key: string
): string[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(key);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function saveTabOrder(
  storage: Pick<Storage, 'setItem'> | null | undefined,
  key: string,
  tabs: TabRef[]
): void {
  if (!storage) return;
  try {
    storage.setItem(key, JSON.stringify(tabs.map(tabKey)));
  } catch {
    // Ignore storage quota errors
  }
}

export function applyTabOrder(tabs: TabRef[], savedKeys: string[]): TabRef[] {
  if (savedKeys.length === 0 || tabs.length <= 1) return tabs;
  const rank = new Map(savedKeys.map((k, i) => [k, i]));
  return [...tabs].sort((a, b) => {
    const ra = rank.get(tabKey(a));
    const rb = rank.get(tabKey(b));
    if (ra != null && rb != null) return ra - rb;
    if (ra != null) return -1;
    if (rb != null) return 1;
    return 0;
  });
}

export function sameTab(a: TabRef | null, b: TabRef | null): boolean {
  return Boolean(a && b && a.kind === b.kind && a.id === b.id);
}

export function openTabInList(tabs: TabRef[], ref: TabRef): TabRef[] {
  if (tabs.some((t) => sameTab(t, ref))) return tabs;
  return [...tabs, ref];
}

export function closeTabInList(
  tabs: TabRef[],
  closing: TabRef,
  currentActive: TabRef | null
): { tabs: TabRef[]; nextActive: TabRef | null } {
  const idx = tabs.findIndex((t) => sameTab(t, closing));
  if (idx < 0) return { tabs, nextActive: currentActive };
  const nextTabs = tabs.filter((t) => !sameTab(t, closing));
  if (!sameTab(currentActive, closing)) {
    return { tabs: nextTabs, nextActive: currentActive };
  }
  if (nextTabs.length === 0) {
    return { tabs: [], nextActive: null };
  }
  const nextIdx = Math.min(idx, nextTabs.length - 1);
  return { tabs: nextTabs, nextActive: nextTabs[nextIdx] };
}

export function replaceTabInList(tabs: TabRef[], from: TabRef, to: TabRef): TabRef[] {
  const withoutTarget = tabs.filter((t) => !sameTab(t, to));
  const idx = withoutTarget.findIndex((t) => sameTab(t, from));
  if (idx < 0) return openTabInList(withoutTarget, to);
  return withoutTarget.map((t, i) => (i === idx ? to : t));
}

function buildPendingTab(
  id: number,
  active: boolean,
  pendingTabs: Record<number, PendingTabMeta>
): TabView {
  const meta = pendingTabs[id];
  return {
    key: `pending-${id}`,
    kind: 'pending',
    id,
    label: meta?.label || 'Workspace baru',
    active,
    agent: meta?.agent,
    working: meta?.working ?? true
  };
}

function buildOrchTab(
  id: number,
  active: boolean,
  orch: Orchestrator | undefined,
  sessionStates: Record<number, string>,
  livePanes: Set<number>,
  paneStates: Record<number, string>
): TabView {
  const title = orch?.title?.trim();
  const label = orch ? title || `O${orch.number} · ${orch.agent}` : `O${id}`;
  const st = orch ? sessionStates[orch.id] : undefined;
  const paneSt = orch?.pane_id != null ? paneStates[orch.pane_id] : undefined;
  const asking = st === 'blocked' || paneSt === 'blocked';
  const working =
    !asking &&
    Boolean(
      st === 'working' ||
      st === 'starting' ||
      (orch?.pane_id != null && livePanes.has(orch.pane_id))
    );
  return {
    key: `orch-${id}`,
    kind: 'orch',
    id,
    label,
    active,
    agent: orch?.agent,
    working,
    asking
  };
}

function buildShellTab(
  id: number,
  active: boolean,
  shellOrchByPane: Record<number, number>
): TabView {
  const num = shellOrchByPane[id];
  const label = num != null ? `Shell · O${num}` : `Shell · #${id}`;
  return { key: `shell-${id}`, kind: 'shell', id, label, active };
}

function buildWorkerTab(
  id: number,
  active: boolean,
  worker: WorkerRecord | undefined,
  paneStates: Record<number, string>,
  tasksById: Map<number, TaskItem>
): TabView {
  const code = worker?.task_id ?? id;
  const label = worker ? `T${code} · ${worker.agent}` : `T${id}`;
  const paneSt = worker?.pane_id != null ? paneStates[worker.pane_id] : undefined;
  const task = worker?.task_id != null ? tasksById.get(worker.task_id) : undefined;
  const asking = paneSt === 'blocked' || task?.status === 'needs_you';
  return {
    key: `worker-${id}`,
    kind: 'worker',
    id,
    label,
    active,
    agent: worker?.agent,
    working: !asking && worker?.status === 'running',
    asking
  };
}

export function buildTabViews(
  tabs: TabRef[],
  active: TabRef | null,
  model: CoreModel,
  shellOrchByPane: Record<number, number> = {},
  sessionStates: Record<number, string> = {},
  pendingTabs: Record<number, PendingTabMeta> = {}
): TabView[] {
  const orchById = new Map(model.orchestrators.map((o) => [o.id, o]));
  const workerById = new Map(model.workers.map((w) => [w.id, w]));
  const tasksById = new Map(model.tasks.map((t) => [t.id, t]));
  const livePanes = new Set(model.panes.filter((p) => p.status === 'running').map((p) => p.id));
  return tabs.map((t) => {
    const isActive = sameTab(t, active);
    if (t.kind === 'pending') return buildPendingTab(t.id, isActive, pendingTabs);
    if (t.kind === 'orch') {
      return buildOrchTab(
        t.id,
        isActive,
        orchById.get(t.id),
        sessionStates,
        livePanes,
        model.paneStates
      );
    }
    if (t.kind === 'shell') return buildShellTab(t.id, isActive, shellOrchByPane);
    return buildWorkerTab(t.id, isActive, workerById.get(t.id), model.paneStates, tasksById);
  });
}

export function resolveWorkerStatus(
  worker: WorkerRecord,
  task: TaskItem | undefined,
  paneState: string | undefined,
  pane: PaneInfo | undefined
): { label: string; needsYou: boolean; live: boolean } {
  const live = pane ? pane.status === 'running' : worker.status === 'running';
  if (paneState === 'blocked' || task?.status === 'needs_you') {
    return { label: 'Needs you', needsYou: true, live };
  }
  if (task?.status === 'review') return { label: 'Review', needsYou: false, live };
  if (task?.status === 'done') return { label: 'Done', needsYou: false, live };
  if (task?.status === 'failed' || worker.status === 'failed') {
    return { label: 'Gagal', needsYou: false, live };
  }
  return { label: 'On going', needsYou: false, live };
}

export function filterTabViews(tabs: TabView[], query: string): TabView[] {
  const q = query.trim().toLowerCase();
  if (!q) return tabs;
  return tabs.filter((t) => t.label.toLowerCase().includes(q));
}

export function filterAgentsForMenu(agents: AgentInfo[], query: string): AgentInfo[] {
  const q = query.trim().toLowerCase();
  if (!q) return agents;
  return agents.filter((a) => {
    const label = (AGENT_DISPLAY_NAMES[a.id] ?? a.name).toLowerCase();
    return label.includes(q) || a.id.toLowerCase().includes(q);
  });
}
