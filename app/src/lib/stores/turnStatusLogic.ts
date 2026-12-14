import type { ModelOption, SessionItem, SessionState } from '$lib/ipc/types';

export type TurnStatus = 'running' | 'completed' | 'failed' | 'cancelled';

export interface TurnStatusDisplay {
  primary: string;
  sub: string | null;
  showSpinner: boolean;
}

export interface TailStatusInput {
  stopping?: boolean;
  retryText?: string | null;
  hasThought?: boolean;
  hasAnyAgentEvent?: boolean;
  hasOutput?: boolean;
  sessionState?: SessionState;
  agentName?: string;
}

export function formatDuration(ms: number): string {
  const totalSecs = Math.max(0, Math.floor(ms / 1000));
  if (totalSecs < 60) return `${totalSecs} dtk`;
  const totalMins = Math.floor(totalSecs / 60);
  if (totalMins < 60) {
    const secs = totalSecs % 60;
    return secs === 0 ? `${totalMins} mnt` : `${totalMins} mnt ${secs} dtk`;
  }
  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  return mins === 0 ? `${hours} jam` : `${hours} jam ${mins} mnt`;
}

export function resolveTailStatus(input: TailStatusInput): string {
  if (input.stopping) return 'Menghentikan…';
  const retry = input.retryText?.trim();
  if (retry) return retry;
  if (input.hasThought) return 'Berpikir';
  const agent = input.agentName || 'Agent';
  if (!input.hasAnyAgentEvent && input.sessionState === 'starting') {
    return `Mengirim ke ${agent}…`;
  }
  if (!input.hasOutput) {
    return `Menunggu ${agent}…`;
  }
  return 'Bekerja…';
}

export function formatTurnStatusLabel(
  status: TurnStatus,
  durationMs: number,
  sessionState?: SessionState,
  agentName = 'Agent',
  hasAnswer = false
): TurnStatusDisplay {
  const dur = formatDuration(durationMs);
  if (status === 'running') {
    const sub = resolveTailStatus({
      sessionState,
      agentName,
      hasAnyAgentEvent: hasAnswer,
      hasOutput: hasAnswer
    });
    return { primary: `Bekerja ${dur}`, sub, showSpinner: true };
  }
  if (status === 'failed') {
    return { primary: `Gagal setelah ${dur}`, sub: null, showSpinner: false };
  }
  if (status === 'cancelled') {
    return { primary: `Dihentikan setelah ${dur}`, sub: null, showSpinner: false };
  }
  return { primary: `Selesai dalam ${dur}`, sub: null, showSpinner: false };
}

export function formatToolGroupSummary(
  tools: Extract<SessionItem, { kind: 'tool' }>[],
  running: boolean
): { text: string; preview: string | null } {
  const active = running || tools.some((t) => t.status === 'in_progress' || t.status === 'pending');
  if (active) {
    return {
      text: `Menjalankan ${tools.length} perintah`,
      preview: tools[tools.length - 1]?.title ?? null
    };
  }
  return { text: `${tools.length} perintah dijalankan`, preview: null };
}

export function formatActivitySummary(status: TurnStatus, durationMs: number): string {
  const dur = formatDuration(durationMs);
  if (status === 'running') return `Bekerja ${dur}…`;
  if (status === 'failed') return `Gagal setelah ${dur}`;
  if (status === 'cancelled') return `Dihentikan setelah ${dur}`;
  return `Bekerja ${dur}`;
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

export function resolveCollapseOpen(
  toggled: boolean | null | undefined,
  defaultOpen: boolean
): boolean {
  return toggled ?? defaultOpen;
}

export function toggleCollapseState(
  toggled: boolean | null | undefined,
  defaultOpen: boolean
): boolean {
  return !resolveCollapseOpen(toggled, defaultOpen);
}
