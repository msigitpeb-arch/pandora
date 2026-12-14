import type { ModelOption, SessionItem, SessionState } from '$lib/ipc/types';

export type TurnStatus = 'running' | 'completed' | 'failed' | 'cancelled';

export interface TurnStatusDisplay {
  primary: string;
  sub: string | null;
  showSpinner: boolean;
}

export function formatDuration(ms: number): string {
  const totalSecs = Math.max(0, Math.floor(ms / 1000));
  if (totalSecs < 60) return `${totalSecs} dtk`;
  const mins = Math.floor(totalSecs / 60);
  const secs = totalSecs % 60;
  return secs === 0 ? `${mins} mnt` : `${mins} mnt ${secs} dtk`;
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
    if (sessionState === 'starting' && !hasAnswer) {
      return { primary: `Mengirim ke ${agentName}…`, sub: null, showSpinner: true };
    }
    if (!hasAnswer) {
      return { primary: `Bekerja ${dur}`, sub: `Menunggu ${agentName}…`, showSpinner: true };
    }
    return { primary: `Bekerja ${dur}`, sub: 'Bekerja…', showSpinner: true };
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
