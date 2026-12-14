import type { ModelOption, PermissionStatus, SessionItem, SessionState } from '$lib/ipc/types';
import type { TurnStatus } from './turnStatusLogic';

export type { TurnStatus, TurnStatusDisplay } from './turnStatusLogic';
export {
  formatActivitySummary,
  formatDuration,
  formatModelEffortLabel,
  formatToolGroupSummary,
  formatTurnStatusLabel
} from './turnStatusLogic';

export type AnsweredPermissionItem = Extract<SessionItem, { kind: 'permission' }> & {
  status: Exclude<PermissionStatus, 'pending'>;
};

export type ActivityItem =
  Extract<SessionItem, { kind: 'thought' | 'tool' | 'plan' }> | AnsweredPermissionItem;

export interface SessionChatConfig {
  busy: boolean;
  stopping?: boolean;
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

export type ThreadEntry =
  | { kind: 'turn'; turn: SessionTurn }
  | { kind: 'agent_switch'; id: string; from: string; to: string };

export function parseToolDetail(detail?: string): { exitCode: number | null; output: string } {
  if (!detail) return { exitCode: null, output: '' };
  const trimmed = detail.trim();
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      const rawCode = parsed.exit_code ?? parsed.exitCode;
      const exitCode = typeof rawCode === 'number' ? rawCode : null;
      const out = parsed.output ?? parsed.stdout ?? parsed.stderr ?? '';
      return { exitCode, output: typeof out === 'string' ? out : '' };
    } catch {
      // Fall back to plain text
    }
  }
  return { exitCode: null, output: detail };
}

export function formatToolTitle(
  tool: Extract<SessionItem, { kind: 'tool' }>,
  worktreePath?: string | null
): string {
  const rel = relativizeWorktreePath(tool.title, worktreePath);
  if (tool.tool_kind === 'read') {
    return /^Membaca\b/i.test(rel) ? rel : `Membaca ${rel}`;
  }
  if (tool.tool_kind === 'edit' || tool.tool_kind === 'write') {
    return /^Mengubah\b/i.test(rel) ? rel : `Mengubah ${rel}`;
  }
  return rel;
}

export function formatReplyQuote(text: string): string {
  return text
    .trim()
    .split('\n')
    .map((line) => `> ${line}`)
    .join('\n')
    .concat('\n\n');
}

export function groupThreadEntries(
  items: SessionItem[],
  startedAtByItemId: Record<string, number> = {},
  nowMs = Date.now()
): ThreadEntry[] {
  const sorted = [...items].sort((a, b) => a.seq - b.seq);
  const entries: ThreadEntry[] = [];
  let current: SessionTurn | null = null;

  for (const item of sorted) {
    if (item.kind === 'agent_switch') {
      current = null;
      entries.push({ kind: 'agent_switch', id: item.item_id, from: item.from, to: item.to });
      continue;
    }
    if (item.kind === 'user') {
      current = createTurn(item.item_id, item);
      entries.push({ kind: 'turn', turn: current });
      continue;
    }
    if (!current) {
      current = createTurn(item.item_id, null);
      entries.push({ kind: 'turn', turn: current });
    }
    applyItemToTurn(current, item);
  }

  for (const entry of entries) {
    if (entry.kind === 'turn' && !entry.turn.end && entry.turn.user) {
      const started = startedAtByItemId[entry.turn.user.item_id];
      if (started != null) {
        entry.turn.durationMs = Math.max(0, nowMs - started);
      }
    }
  }
  return entries;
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
  onSetModel: (model?: string, effort?: string) => void,
  stopping = false
): SessionChatConfig {
  return {
    busy: isSessionBusy(state),
    stopping,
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
    if (item.kind === 'agent_switch') continue;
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
