import type { ModelOption, PermissionStatus, SessionItem, SessionState } from '$lib/ipc/types';

export type AnsweredPermissionItem = Extract<SessionItem, { kind: 'permission' }> & {
  status: Exclude<PermissionStatus, 'pending'>;
};

export type ActivityItem =
  Extract<SessionItem, { kind: 'thought' | 'tool' | 'plan' }> | AnsweredPermissionItem;

export interface SessionChatConfig {
  busy: boolean;
  models: ModelOption[];
  currentModel: string | null;
  effortValues: string[];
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

export function formatModelEffortLabel(
  models: ModelOption[],
  currentModel: string | null,
  effortValues: string[],
  currentEffort: string | null
): string | null {
  if (models.length === 0 && effortValues.length === 0) return null;
  const modelName =
    models.find((m) => m.id === currentModel)?.name ?? currentModel ?? models[0]?.name ?? null;
  const effortName = effortValues.length > 0 ? (currentEffort ?? 'Default') : null;
  const parts = [modelName, effortName].filter((v): v is string => Boolean(v));
  return parts.length > 0 ? `${parts.join(' · ')} ▾` : null;
}

export function isSessionBusy(state: SessionState | undefined): boolean {
  return state === 'working' || state === 'starting' || state === 'blocked';
}

export function buildSessionChatConfig(
  models: ModelOption[],
  currentModel: string | null,
  effortValues: string[],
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
    running: true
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
      break;
    case 'error':
      turn.errors.push(item);
      break;
    case 'exited':
      turn.exited = item;
      turn.running = false;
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
