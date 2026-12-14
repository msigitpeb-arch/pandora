import type { CoreModel, PaneInfo, TaskItem, WorkerRecord } from './coreLogic';

export type TabKind = 'orch' | 'worker' | 'shell';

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

export function buildTabViews(
  tabs: TabRef[],
  active: TabRef | null,
  model: CoreModel,
  shellOrchByPane: Record<number, number> = {},
  sessionStates: Record<number, string> = {}
): TabView[] {
  const orchById = new Map(model.orchestrators.map((o) => [o.id, o]));
  const workerById = new Map(model.workers.map((w) => [w.id, w]));
  const livePanes = new Set(model.panes.filter((p) => p.status === 'running').map((p) => p.id));
  return tabs.map((t) => {
    if (t.kind === 'orch') {
      const o = orchById.get(t.id);
      const title = o?.title?.trim();
      const label = o ? title || `O${o.number} · ${o.agent}` : `O${t.id}`;
      const st = o ? sessionStates[o.id] : undefined;
      const working = Boolean(
        st === 'working' || st === 'starting' || (o?.pane_id != null && livePanes.has(o.pane_id))
      );
      return {
        key: `orch-${t.id}`,
        kind: 'orch',
        id: t.id,
        label,
        active: sameTab(t, active),
        agent: o?.agent,
        working
      };
    }
    if (t.kind === 'shell') {
      const num = shellOrchByPane[t.id];
      const label = num != null ? `Shell · O${num}` : `Shell · #${t.id}`;
      return { key: `shell-${t.id}`, kind: 'shell', id: t.id, label, active: sameTab(t, active) };
    }
    const w = workerById.get(t.id);
    const code = w?.task_id ?? t.id;
    const label = w ? `T${code} · ${w.agent}` : `T${t.id}`;
    return {
      key: `worker-${t.id}`,
      kind: 'worker',
      id: t.id,
      label,
      active: sameTab(t, active),
      agent: w?.agent,
      working: w?.status === 'running'
    };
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
