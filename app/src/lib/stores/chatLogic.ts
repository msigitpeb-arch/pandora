export type RawChatMessage =
  | { id: string; ts: string | null; kind: 'user'; text: string }
  | { id: string; ts: string | null; kind: 'agent'; text: string }
  | {
      id: string;
      ts: string | null;
      kind: 'tool_call';
      tool_id: string;
      name: string;
      summary: string;
    }
  | {
      id: string;
      ts: string | null;
      kind: 'tool_result';
      tool_id: string;
      text: string;
      is_error: boolean;
    }
  | { id: string; ts: string | null; kind: 'permission'; tool_id: string; denied: boolean };

export interface ChatDisplayItem {
  id: string;
  role: 'user' | 'agent' | 'tool' | 'note';
  text: string;
  by?: string;
  isError?: boolean;
  retryText?: string;
}

export function buildChatDisplayItems(
  messages: RawChatMessage[],
  agentName: string
): ChatDisplayItem[] {
  const resultByToolId = new Map<string, { text: string; is_error: boolean }>();
  for (const m of messages) {
    if (m.kind === 'tool_result') {
      resultByToolId.set(m.tool_id, { text: m.text, is_error: m.is_error });
    }
  }

  const out: ChatDisplayItem[] = [];
  let lastUserText: string | undefined;

  for (const m of messages) {
    if (m.kind === 'user') {
      lastUserText = m.text;
      out.push({ id: m.id, role: 'user', text: m.text });
    } else if (m.kind === 'agent') {
      out.push({
        id: m.id,
        role: 'agent',
        text: m.text,
        by: agentName,
        retryText: lastUserText
      });
    } else if (m.kind === 'tool_call') {
      const label = m.summary ? `${m.name}: ${m.summary}` : m.name;
      const res = resultByToolId.get(m.tool_id);
      out.push({
        id: m.id,
        role: 'tool',
        text: label,
        isError: res?.is_error ?? false
      });
    } else if (m.kind === 'permission' && m.denied) {
      out.push({ id: m.id, role: 'note', text: 'Izin ditolak oleh user' });
    }
  }

  return out;
}

export function extractPermissionPrompt(lines: string[]): string | null {
  const cleaned = lines.map((l) => l.trim()).filter(Boolean);
  if (cleaned.length === 0) return null;
  const tail = cleaned.slice(-20);
  const trust = tail.find((l) => l.includes('trust this folder'));
  if (trust) return 'Percayai folder workspace ini?';
  const reqIdx = tail.findIndex(
    (l) => l.startsWith('Do you want to proceed') || l.startsWith('This command requires approval')
  );
  if (reqIdx >= 0) {
    const cmdLine = tail
      .slice(Math.max(0, reqIdx - 5), reqIdx)
      .find((l) => !l.startsWith('─') && l !== 'Bash command' && !l.startsWith('This command'));
    return cmdLine ? `minta izin menjalankan ${cmdLine}` : 'minta izin menjalankan perintah';
  }
  return 'minta izin untuk melanjutkan';
}

export type ChatMode = 'transcript' | 'terminal';

export function chatModeFor(agentId: string, paneMode?: ChatMode): ChatMode {
  if (paneMode) return paneMode;
  return agentId === 'claude' ? 'transcript' : 'terminal';
}

export function mergeChatMessages(
  existing: RawChatMessage[],
  incoming: RawChatMessage[]
): RawChatMessage[] {
  if (incoming.length === 0) return existing;
  const seen = new Set(existing.map((m) => m.id));
  const added = incoming.filter((m) => !seen.has(m.id));
  return added.length > 0 ? [...existing, ...added] : existing;
}
