import type { ModelOption } from '$lib/ipc/types';
import type { AgentInfo } from './coreLogic';
import { AGENT_DISPLAY_NAMES } from './sidebarLogic';

export interface PendingAgentSwitch {
  agent: string;
  agentName: string;
  model?: string;
  modelName?: string;
  effort?: string;
}

export interface PickerAgentEntry {
  id: string;
  name: string;
  hasChat: boolean;
  hasTerminal: boolean;
  ackMissing: boolean;
  models: ModelOption[];
  effortValues: ModelOption[];
}

export const PICKER_MODEL_LIMIT = 6;

function normalizeModelLabel(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[\s._]+/g, '-');
}

export function shouldShowModelId(model: ModelOption): boolean {
  return normalizeModelLabel(model.id) !== normalizeModelLabel(model.name);
}

export function splitVisibleModels(
  models: ModelOption[],
  expanded: boolean,
  limit = PICKER_MODEL_LIMIT
): { visible: ModelOption[]; hiddenCount: number } {
  if (expanded || models.length <= limit) {
    return { visible: models, hiddenCount: 0 };
  }
  return {
    visible: models.slice(0, limit),
    hiddenCount: models.length - limit
  };
}

export function pickerSearchPlaceholder(query: string, activeAgentName?: string): string {
  if (query.trim().length > 0 || !activeAgentName) {
    return 'Cari semua agent dan model…';
  }
  return `Cari model ${activeAgentName}…`;
}

const EFFORT_SHORT: Record<string, string> = {
  low: 'Low',
  medium: 'Med',
  high: 'High',
  xhigh: 'XHigh',
  max: 'Max'
};

const EFFORT_FULL: Record<string, string> = {
  minimal: 'Minimal',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'Extra high',
  max: 'Max'
};

export function shortEffortLabel(effortId: string | null | undefined): string | null {
  if (!effortId) return null;
  const key = effortId.toLowerCase();
  if (EFFORT_SHORT[key]) return EFFORT_SHORT[key];
  return effortId;
}

export function fullEffortLabel(effortId: string | null | undefined): string | null {
  if (!effortId) return null;
  const key = effortId.toLowerCase();
  if (key === 'none') return null;
  if (EFFORT_FULL[key]) return EFFORT_FULL[key];
  return effortId.charAt(0).toUpperCase() + effortId.slice(1);
}

export function normalizeEffortOptions(efforts: ModelOption[]): ModelOption[] {
  return efforts
    .filter((e) => e.id.toLowerCase() !== 'none')
    .map((e) => ({
      id: e.id,
      name: fullEffortLabel(e.id) ?? e.name
    }));
}

export function formatPillParts(
  models: ModelOption[],
  currentModel: string | null,
  effortValues: ModelOption[],
  currentEffort: string | null,
  agentId: string
): { model: string; effort: string | null } {
  const modelObj = models.find((m) => m.id === currentModel) ?? models[0] ?? null;
  const model = modelObj?.name ?? currentModel ?? AGENT_DISPLAY_NAMES[agentId] ?? agentId;
  const effObj = currentEffort ? effortValues.find((e) => e.id === currentEffort) : null;
  const effort = currentEffort ? shortEffortLabel(effObj?.id ?? currentEffort) : null;
  return { model, effort };
}

export function buildPickerEntries(
  agents: AgentInfo[],
  currentAgentId: string,
  sessionModels: ModelOption[],
  sessionEfforts: ModelOption[]
): PickerAgentEntry[] {
  const installed = agents.filter((a) => a.installed);
  const source = installed.length > 0 ? installed : agents;
  return source.map((a) => {
    const hasChat = Boolean(a.chat);
    const ackMissing = Boolean(a.chat?.ack_required && !a.chat.ack);
    const isCurrent = a.id === currentAgentId;
    const models = isCurrent && sessionModels.length > 0 ? sessionModels : (a.chat?.models ?? []);
    const rawEfforts =
      isCurrent && sessionEfforts.length > 0 ? sessionEfforts : (a.chat?.effort_values ?? []);
    const effortValues = normalizeEffortOptions(rawEfforts);
    return {
      id: a.id,
      name: AGENT_DISPLAY_NAMES[a.id] ?? a.name,
      hasChat,
      hasTerminal: a.installed,
      ackMissing,
      models,
      effortValues
    };
  });
}

export function filterPickerEntries(
  entries: PickerAgentEntry[],
  query: string
): PickerAgentEntry[] {
  const q = query.trim().toLowerCase();
  if (!q) return entries;
  const out: PickerAgentEntry[] = [];
  for (const entry of entries) {
    const agentMatches = entry.name.toLowerCase().includes(q) || entry.id.toLowerCase().includes(q);
    if (agentMatches) {
      out.push(entry);
      continue;
    }
    const matchedModels = entry.models.filter(
      (m) => m.name.toLowerCase().includes(q) || m.id.toLowerCase().includes(q)
    );
    if (matchedModels.length > 0) {
      out.push({ ...entry, models: matchedModels });
    }
  }
  return out;
}

export function createPendingSwitch(
  agent: PickerAgentEntry,
  model?: ModelOption,
  effort?: string
): PendingAgentSwitch {
  return {
    agent: agent.id,
    agentName: agent.name,
    model: model?.id,
    modelName: model?.name,
    effort: effort || undefined
  };
}

export function resolveActiveModel(
  activeEntry: PickerAgentEntry | undefined,
  currentAgent: string,
  currentModel: string | null,
  pendingSwitch: PendingAgentSwitch | null
): string | null {
  if (!activeEntry) return null;
  if (activeEntry.id === pendingSwitch?.agent) {
    return pendingSwitch.model ?? activeEntry.models[0]?.id ?? null;
  }
  if (activeEntry.id === currentAgent) {
    return currentModel ?? activeEntry.models[0]?.id ?? null;
  }
  return activeEntry.models[0]?.id ?? null;
}

export function resolveActiveEffort(
  activeEntry: PickerAgentEntry | undefined,
  currentAgent: string,
  currentEffort: string | null,
  pendingSwitch: PendingAgentSwitch | null
): string | null {
  if (!activeEntry) return null;
  if (activeEntry.id === pendingSwitch?.agent) return pendingSwitch.effort ?? null;
  if (activeEntry.id === currentAgent) return currentEffort;
  return null;
}

function trapPickerTab(e: KeyboardEvent, popEl: HTMLElement) {
  const focusable = [
    ...popEl.querySelectorAll<HTMLElement>(
      'button:not(:disabled), input:not(:disabled), [tabindex]:not([tabindex="-1"])'
    )
  ];
  if (focusable.length === 0) return;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
}

function movePickerFocus(e: KeyboardEvent, popEl: HTMLElement) {
  const items = [...popEl.querySelectorAll<HTMLButtonElement>('.model-row:not(:disabled)')];
  if (items.length === 0) return;
  e.preventDefault();
  const idx = items.indexOf(document.activeElement as HTMLButtonElement);
  const step = e.key === 'ArrowDown' ? 1 : -1;
  const next = idx < 0 ? 0 : (idx + step + items.length) % items.length;
  items[next].focus();
}

export function handlePickerKeyDown(
  e: KeyboardEvent,
  popEl: HTMLElement | undefined,
  onClose: () => void
) {
  if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    onClose();
    return;
  }
  if (!popEl) return;
  if (e.key === 'Tab') trapPickerTab(e, popEl);
  else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') movePickerFocus(e, popEl);
}
