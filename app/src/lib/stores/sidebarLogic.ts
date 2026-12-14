import type { SessionState } from '$lib/ipc/types';
import type { CoreModel, Orchestrator, TaskItem, WorkerRecord } from './coreLogic';

export const AGENT_DISPLAY_NAMES: Record<string, string> = {
  claude: 'Claude Code',
  agy: 'Antigravity',
  opencode: 'OpenCode',
  codex: 'Codex',
  gemini: 'Gemini CLI'
};

export interface SidebarRow {
  kind: 'orch' | 'worker';
  id: number;
  shortCode: string;
  title: string;
  meta: string;
  age: string;
  dotColor: string;
  badgeLabel: string | null;
  badgeVariant: 'amber' | 'review' | null;
  active: boolean;
  done: boolean;
  folded: boolean;
  childCount: number;
  isMain: boolean;
  working: boolean;
}

const AVATAR_PALETTE = ['#3b5f8a', '#5b528c', '#3d7068', '#7a5c3e', '#6f4c6e', '#4b6b50'];

export function projectAvatarColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0;
  }
  return AVATAR_PALETTE[Math.abs(hash) % AVATAR_PALETTE.length];
}

export function isMainBranch(branch: string | null | undefined): boolean {
  return branch === 'main' || branch === 'master';
}

export function formatRelativeAge(
  createdUnix: number,
  nowUnix = Math.floor(Date.now() / 1000)
): string {
  if (!createdUnix || createdUnix <= 0) return '';
  const diff = Math.max(0, nowUnix - createdUnix);
  const mins = Math.floor(diff / 60);
  if (mins < 1) return 'baru';
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}j`;
  return `${Math.floor(hours / 24)}h`;
}

export function slugifyBranchPreview(title: string, nextNumber: number): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return `pandora/or${nextNumber}-${slug || 'orch'}`;
}

export function nextOrchNumber(orchestrators: Orchestrator[], projectId: number): number {
  let max = 0;
  for (const o of orchestrators) {
    if (o.project_id === projectId && o.number > max) max = o.number;
  }
  return max + 1;
}

function workerDotAndBadge(
  w: WorkerRecord,
  task: TaskItem | undefined,
  paneState: string | undefined
): {
  dotColor: string;
  badgeLabel: string | null;
  badgeVariant: 'amber' | 'review' | null;
  done: boolean;
} {
  if (paneState === 'blocked' || task?.status === 'needs_you') {
    return {
      dotColor: 'var(--amber)',
      badgeLabel: 'Needs you',
      badgeVariant: 'amber',
      done: false
    };
  }
  if (task?.status === 'review') {
    return {
      dotColor: 'var(--status-review)',
      badgeLabel: 'Review',
      badgeVariant: 'review',
      done: false
    };
  }
  if (task?.status === 'done') {
    return {
      dotColor: 'var(--status-done)',
      badgeLabel: null,
      badgeVariant: null,
      done: true
    };
  }
  if (task?.status === 'failed' || w.status === 'failed') {
    return {
      dotColor: 'var(--red)',
      badgeLabel: null,
      badgeVariant: null,
      done: false
    };
  }
  return {
    dotColor: 'var(--status-ongoing)',
    badgeLabel: null,
    badgeVariant: null,
    done: false
  };
}

function orchDotColor(
  orch: Orchestrator,
  paneStates: Record<number, string>,
  sessionStates?: Record<number, SessionState>
): string {
  if (orch.open_in === 'chat') {
    const st = sessionStates?.[orch.id] ?? 'idle';
    if (st === 'blocked') return 'var(--amber)';
    if (st === 'working' || st === 'starting') return 'var(--status-ongoing)';
    return 'var(--status-ready)';
  }
  if (orch.pane_id == null) return 'var(--status-ready)';
  const st = paneStates[orch.pane_id];
  if (st === 'blocked') return 'var(--amber)';
  if (st === 'working') return 'var(--status-ongoing)';
  return 'var(--status-done)';
}

export function buildSidebarRows(
  model: CoreModel,
  projectId: number | null,
  folded: Record<number, boolean>,
  active: { page: string; orchId: number | null; workerId: number | null },
  nowUnix = Math.floor(Date.now() / 1000),
  sessionStates?: Record<number, SessionState>
): { full: SidebarRow[]; mini: SidebarRow[] } {
  if (projectId == null) return { full: [], mini: [] };
  const orchs = model.orchestrators.filter((o) => o.project_id === projectId);
  const taskById = new Map(model.tasks.map((t) => [t.id, t]));
  const full: SidebarRow[] = [];
  const mini: SidebarRow[] = [];

  for (const o of orchs) {
    const kids = model.workers.filter((w) => w.orchestrator_id === o.id);
    const isShut = Boolean(folded[o.id]);
    const orchTitle = o.title?.trim() || o.slug?.replace(/-/g, ' ') || `Orchestrator ${o.number}`;
    const metaSuffix = isShut && kids.length > 0 ? `${kids.length} terminal` : 'orchestrator';
    const dotColor = orchDotColor(o, model.paneStates, sessionStates);
    const orchRow: SidebarRow = {
      kind: 'orch',
      id: o.id,
      shortCode: `O${o.number}`,
      title: orchTitle,
      meta: `O${o.number} · ${o.agent} · ${metaSuffix}`,
      age: formatRelativeAge(o.created_at, nowUnix),
      dotColor,
      badgeLabel: null,
      badgeVariant: null,
      active: active.page === 'chat' && active.orchId === o.id,
      done: false,
      folded: isShut,
      childCount: kids.length,
      isMain: isMainBranch(o.branch),
      working: dotColor === 'var(--status-ongoing)'
    };
    full.push(orchRow);
    mini.push(orchRow);

    if (!isShut) {
      for (const w of kids) {
        const task = w.task_id != null ? taskById.get(w.task_id) : undefined;
        const visual = workerDotAndBadge(
          w,
          task,
          w.pane_id != null ? model.paneStates[w.pane_id] : undefined
        );
        const wRow: SidebarRow = {
          kind: 'worker',
          id: w.id,
          shortCode: `T${w.task_id ?? w.id}`,
          title: task?.title ?? `Worker ${w.id}`,
          meta: `T${w.task_id ?? w.id} · ${w.agent}`,
          age: formatRelativeAge(w.created_at, nowUnix),
          dotColor: visual.dotColor,
          badgeLabel: visual.badgeLabel,
          badgeVariant: visual.badgeVariant,
          active: active.page === 'worker' && active.workerId === w.id,
          done: visual.done,
          folded: false,
          childCount: 0,
          isMain: false,
          working: visual.dotColor === 'var(--status-ongoing)'
        };
        full.push(wRow);
        mini.push(wRow);
      }
    }
  }

  return { full, mini };
}
