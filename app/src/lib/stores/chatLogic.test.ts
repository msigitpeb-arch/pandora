import { describe, expect, it } from 'vitest';
import {
  buildChatDisplayItems,
  chatModeFor,
  extractPermissionPrompt,
  mergeChatMessages,
  type RawChatMessage
} from './chatLogic';

describe('chatLogic', () => {
  it('maps transcript messages to display items with retry text and error status', () => {
    const raw: RawChatMessage[] = [
      { id: '1', ts: null, kind: 'user', text: 'Jalankan test' },
      { id: '2', ts: null, kind: 'tool_call', tool_id: 't1', name: 'Bash', summary: 'pytest -q' },
      { id: '3', ts: null, kind: 'tool_result', tool_id: 't1', text: '1 failed', is_error: true },
      { id: '4', ts: null, kind: 'agent', text: 'Ada 1 test gagal.' }
    ];
    const items = buildChatDisplayItems(raw, 'claude');
    expect(items).toEqual([
      { id: '1', role: 'user', text: 'Jalankan test' },
      { id: '2', role: 'tool', text: 'Bash: pytest -q', isError: true },
      {
        id: '4',
        role: 'agent',
        text: 'Ada 1 test gagal.',
        by: 'claude',
        retryText: 'Jalankan test'
      }
    ]);
  });

  it('merges appended chat messages without duplicates and extracts permission prompt', () => {
    const m1: RawChatMessage = { id: 'a', ts: null, kind: 'user', text: 'hi' };
    const m2: RawChatMessage = { id: 'b', ts: null, kind: 'agent', text: 'halo' };
    expect(mergeChatMessages([m1], [m1, m2])).toEqual([m1, m2]);

    const prompt = extractPermissionPrompt([
      'Bash command',
      '  git init',
      'This command requires approval',
      'Do you want to proceed?'
    ]);
    expect(prompt).toContain('git init');
  });

  it('resolves chat mode from paneMode override or agent fallback', () => {
    expect(chatModeFor('claude', 'terminal')).toBe('terminal');
    expect(chatModeFor('agy', 'transcript')).toBe('transcript');
    expect(chatModeFor('claude')).toBe('transcript');
    expect(chatModeFor('agy')).toBe('terminal');
    expect(chatModeFor('opencode')).toBe('terminal');
    expect(chatModeFor('codex')).toBe('terminal');
    expect(chatModeFor('gemini')).toBe('terminal');
  });
});
