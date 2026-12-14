import type { CoreModel, Orchestrator, PaneInfo, TaskItem, WorkerRecord } from './coreLogic';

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
  livePanes: Set<number>
): TabView {
  const title = orch?.title?.trim();
  const label = orch ? title || `O${orch.number} · ${orch.agent}` : `O${id}`;
  const st = orch ? sessionStates[orch.id] : undefined;
  const working = Boolean(
    st === 'working' || st === 'starting' || (orch?.pane_id != null && livePanes.has(orch.pane_id))
  );
  return { key: `orch-${id}`, kind: 'orch', id, label, active, agent: orch?.agent, working };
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

function buildWorkerTab(id: number, active: boolean, worker: WorkerRecord | undefined): TabView {
  const code = worker?.task_id ?? id;
  const label = worker ? `T${code} · ${worker.agent}` : `T${id}`;
  return {
    key: `worker-${id}`,
    kind: 'worker',
    id,
    label,
    active,
    agent: worker?.agent,
    working: worker?.status === 'running'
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
  const livePanes = new Set(model.panes.filter((p) => p.status === 'running').map((p) => p.id));
  return tabs.map((t) => {
    const isActive = sameTab(t, active);
    if (t.kind === 'pending') return buildPendingTab(t.id, isActive, pendingTabs);
    if (t.kind === 'orch') {
      return buildOrchTab(t.id, isActive, orchById.get(t.id), sessionStates, livePanes);
    }
    if (t.kind === 'shell') return buildShellTab(t.id, isActive, shellOrchByPane);
    return buildWorkerTab(t.id, isActive, workerById.get(t.id));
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
