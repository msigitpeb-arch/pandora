import { formatPillParts, type PendingAgentSwitch } from './agentPickerLogic';
import type { AgentInfo, Orchestrator } from './coreLogic';
import type { SessionChatConfig } from './sessionLogic';
import { AGENT_DISPLAY_NAMES } from './sidebarLogic';

export const SLASH_COMMANDS = ['/model', '/compact', '/review', '/clear'] as const;

export interface AttachmentInfo {
  original_name: string;
  stored_path: string;
  converted: string[];
  sensitive: string | null;
  warnings: string[];
}

export interface AttachedChip {
  id: string;
  label: string;
  mentionPath: string;
  sensitive: boolean;
}

export function isMenuTriggerActive(draft: string): boolean {
  const word = draft.split(/\s+/).pop() ?? '';
  return word.startsWith('@') || word.startsWith('/');
}

export function buildMenuItems(draft: string, worktreeFiles: string[]): string[] {
  const word = draft.split(/\s+/).pop() ?? '';
  if (word.startsWith('@')) {
    const q = word.slice(1).toLowerCase();
    return worktreeFiles
      .filter((f) => !q || f.toLowerCase().includes(q))
      .slice(0, 8)
      .map((f) => `@${f}`);
  }
  if (word.startsWith('/')) {
    const q = word.toLowerCase();
    return SLASH_COMMANDS.filter((c) => c.startsWith(q));
  }
  return [];
}

export function applyMenuSelection(draft: string, picked: string): string {
  const match = draft.match(/^(.*\s)?\S*$/);
  const prefix = match?.[1] ?? '';
  return `${prefix}${picked} `;
}

export function toAttachedChip(info: AttachmentInfo): AttachedChip {
  const target = info.converted[0] ?? info.stored_path;
  const normalized = target.replace(/\\/g, '/');
  const idx = normalized.lastIndexOf('.pandora/lampiran/');
  const mentionPath = idx >= 0 ? normalized.slice(idx) : `.pandora/lampiran/${info.original_name}`;
  const convertedName = info.converted[0]?.split(/[/\\]/).pop() ?? '';
  const ext = convertedName.includes('.') ? `.${convertedName.split('.').pop()}` : '';
  const label = ext ? `${info.original_name} → ${ext}` : info.original_name;
  return {
    id: `${info.stored_path}-${Date.now()}`,
    label,
    mentionPath,
    sensitive: Boolean(info.sensitive)
  };
}

export function formatComposerPayload(text: string, attachments: AttachedChip[]): string {
  const trimmed = text.trim();
  const refs = attachments.map((a) => `@${a.mentionPath}`);
  return [trimmed, ...refs].filter(Boolean).join(' ');
}

export function isSensitiveAttachmentError(message: string): boolean {
  return message.toLowerCase().includes('sensitive file:');
}

export function buildComposerPillParts(
  sessionChat: SessionChatConfig | null,
  pendingSwitch: PendingAgentSwitch | null,
  agentId: string
): { model: string; effort: string | null } | null {
  if (!sessionChat) return null;
  if (pendingSwitch) {
    return formatPillParts(
      [],
      pendingSwitch.modelName ?? pendingSwitch.model ?? null,
      [],
      pendingSwitch.effort ?? null,
      pendingSwitch.agent
    );
  }
  return formatPillParts(
    sessionChat.models,
    sessionChat.currentModel,
    sessionChat.effortValues,
    sessionChat.currentEffort,
    agentId
  );
}

export function listOtherAgents(
  agents: AgentInfo[],
  currentAgentId: string | undefined
): { id: string; label: string }[] {
  const source =
    agents.length > 0
      ? agents.map((a) => ({ id: a.id, label: a.name }))
      : Object.entries(AGENT_DISPLAY_NAMES).map(([id, label]) => ({ id, label }));
  return source.filter((a) => a.id !== currentAgentId);
}

export async function submitComposerPayload(
  orch: Orchestrator | null,
  draft: string,
  attachments: AttachedChip[],
  onSend: (text: string) => Promise<void>
): Promise<string | null> {
  if (!orch) return 'Pilih atau buat orchestrator dulu.';
  const payload = formatComposerPayload(draft, attachments);
  if (!payload) return 'Tulis pesan atau lampirkan file dulu.';
  await onSend(payload);
  return null;
}

export function isComposerSubmitKey(e: KeyboardEvent): boolean {
  return e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229;
}

export function formatWorktreeLabel(orch: Orchestrator | null): string {
  return orch
    ? `${orch.slug ?? orch.title ?? `O${orch.number}`} · Worktree`
    : 'Belum ada orchestrator';
}
