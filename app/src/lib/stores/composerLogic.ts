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
