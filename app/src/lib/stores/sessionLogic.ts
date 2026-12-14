import type { ModelOption, PermissionStatus, SessionItem, SessionState } from '$lib/ipc/types';

export type AnsweredPermissionItem = Extract<SessionItem, { kind: 'permission' }> & {
  status: Exclude<PermissionStatus, 'pending'>;
};

export type ActivityItem =
  Extract<SessionItem, { kind: 'thought' | 'tool' | 'plan' }> | AnsweredPermissionItem;

export type TurnStatus = 'running' | 'completed' | 'failed' | 'cancelled';

export interface SessionChatConfig {
  busy: boolean;
  models: ModelOption[];
  currentModel: string | null;
  effortValues: ModelOption[];
  currentEffort: string | null;
  onCancel: () => void;
  onSetModel: (model?: string, effort?: string) => void;
}

export interface SessionTurn {
  id: string;
  user: Extract<SessionItem, { kind: 'user' }> | null;
  activity: ActivityItem[];
  answer: Extract<SessionItem, { kind: 'agent' }>[];
  pendingPermission: Extract<SessionItem, { kind: 'permission' }> | null;
  end: Extract<SessionItem, { kind: 'turn_end' }> | null;
  errors: Extract<SessionItem, { kind: 'error' }>[];
  exited: Extract<SessionItem, { kind: 'exited' }> | null;
  durationMs: number;
  running: boolean;
  status: TurnStatus;
}

export function upsertItem(items: SessionItem[], next: SessionItem): SessionItem[] {
  const idx = items.findIndex((it) => it.item_id === next.item_id);
  const merged = idx >= 0 ? items.map((it, i) => (i === idx ? next : it)) : [...items, next];
  return merged.sort((a, b) => a.seq - b.seq);
}

export function formatDuration(ms: number): string {
  const totalSecs = Math.max(0, Math.floor(ms / 1000));
  if (totalSecs < 60) return `${totalSecs} dtk`;
  const mins = Math.floor(totalSecs / 60);
  const secs = totalSecs % 60;
  return secs === 0 ? `${mins} mnt` : `${mins} mnt ${secs} dtk`;
}

export function formatActivitySummary(status: TurnStatus, durationMs: number): string {
  const dur = formatDuration(durationMs);
  if (status === 'running') return `Bekerja ${dur}…`;
  if (status === 'failed') return `Gagal setelah ${dur}`;
  if (status === 'cancelled') return `Dihentikan setelah ${dur}`;
  return `Bekerja ${dur}`;
}

function splitPathSuffix(raw: string): [string, string] {
  const hash = raw.indexOf('#');
  const query = raw.indexOf('?');
  const cut = hash >= 0 && query >= 0 ? Math.min(hash, query) : Math.max(hash, query);
  return cut >= 0 ? [raw.slice(0, cut), raw.slice(cut)] : [raw, ''];
}

function normalizeFileTarget(pathPart: string, isFileUrl: boolean): string {
  let path = pathPart;
  if (isFileUrl) {
    path = path.replace(/^file:\/\/(?:localhost)?/i, '');
    try {
      path = decodeURIComponent(path);
    } catch {
      // Keep raw path if percent-encoding is malformed
    }
  }
  path = path.replace(/\\/g, '/').replace(/^\/\/\?\//, '');
  if (/^\/[A-Za-z]:\//.test(path)) path = path.slice(1);
  return path;
}

export function relativizeWorktreePath(raw: string, worktreePath?: string | null): string {
  const isFileUrl = /^file:/i.test(raw);
  const [pathPart, suffix] = splitPathSuffix(raw);
  const normPath = normalizeFileTarget(pathPart, isFileUrl);
  const wt = worktreePath
    ? worktreePath
        .replace(/\\/g, '/')
        .replace(/^\/\/\?\//, '')
        .replace(/\/+$/, '')
    : '';
  if (wt && wt !== '/') {
    const prefix = `${wt}/`;
    const isWin = /^[A-Za-z]:/.test(wt);
    const match = isWin
      ? normPath.slice(0, prefix.length).toLowerCase() === prefix.toLowerCase()
      : normPath.startsWith(prefix);
    if (match) return `${normPath.slice(prefix.length)}${suffix}`;
  }
  return isFileUrl ? `${normPath}${suffix}` : raw;
}

export function formatModelEffortLabel(
  models: ModelOption[],
  currentModel: string | null,
  effortValues: ModelOption[],
  currentEffort: string | null
): string | null {
  if (models.length === 0 && effortValues.length === 0) return null;
  const modelName =
    models.find((m) => m.id === currentModel)?.name ?? currentModel ?? models[0]?.name ?? null;
  const effortName = currentEffort
    ? (effortValues.find((e) => e.id === currentEffort)?.name ?? currentEffort)
    : null;
  const parts = [modelName, effortName].filter((v): v is string => Boolean(v));
  if (parts.length > 0) return parts.join(' · ');
  return effortValues.length > 0 ? 'Default' : null;
}

export function isSessionBusy(state: SessionState | undefined): boolean {
  return state === 'working' || state === 'starting' || state === 'blocked';
}

export function buildSessionChatConfig(
  models: ModelOption[],
  currentModel: string | null,
  effortValues: ModelOption[],
  currentEffort: string | null,
  state: SessionState | undefined,
  onCancel: () => void,
  onSetModel: (model?: string, effort?: string) => void
): SessionChatConfig {
  return {
    busy: isSessionBusy(state),
    models,
    currentModel,
    effortValues,
    currentEffort,
    onCancel,
    onSetModel
  };
}

function createTurn(id: string, user: Extract<SessionItem, { kind: 'user' }> | null): SessionTurn {
  return {
    id,
    user,
    activity: [],
    answer: [],
    pendingPermission: null,
    end: null,
    errors: [],
    exited: null,
    durationMs: 0,
    running: true,
    status: 'running'
  };
}

function applyItemToTurn(turn: SessionTurn, item: SessionItem) {
  switch (item.kind) {
    case 'thought':
    case 'tool':
    case 'plan':
      turn.activity.push(item);
      break;
    case 'permission':
      if (item.status === 'pending') turn.pendingPermission = item;
      else turn.activity.push(item as AnsweredPermissionItem);
      break;
    case 'agent':
      turn.answer.push(item);
      break;
    case 'turn_end':
      turn.end = item;
      turn.running = false;
      turn.durationMs = item.duration_ms;
      if (item.stop_reason === 'error' || turn.errors.length > 0) turn.status = 'failed';
      else if (item.stop_reason === 'cancelled') turn.status = 'cancelled';
      else turn.status = 'completed';
      break;
    case 'error':
      turn.errors.push(item);
      turn.status = 'failed';
      turn.running = false;
      break;
    case 'exited':
      turn.exited = item;
      turn.running = false;
      if (turn.status === 'running') {
        turn.status = item.code && item.code !== 0 ? 'failed' : 'completed';
      }
      break;
  }
}

export function groupTurns(
  items: SessionItem[],
  startedAtByItemId: Record<string, number> = {},
  nowMs = Date.now()
): SessionTurn[] {
  const sorted = [...items].sort((a, b) => a.seq - b.seq);
  const turns: SessionTurn[] = [];
  let current: SessionTurn | null = null;

  for (const item of sorted) {
    if (item.kind === 'user') {
      current = createTurn(item.item_id, item);
      turns.push(current);
      continue;
    }
    if (!current) {
      current = createTurn(item.item_id, null);
      turns.push(current);
    }
    applyItemToTurn(current, item);
  }

  for (const turn of turns) {
    if (!turn.end && turn.user) {
      const started = startedAtByItemId[turn.user.item_id];
      if (started != null) {
        turn.durationMs = Math.max(0, nowMs - started);
      }
    }
  }

  return turns;
}
