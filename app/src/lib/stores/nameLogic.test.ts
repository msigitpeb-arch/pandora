import { describe, expect, it } from 'vitest';
import type { AgentInfo } from './coreLogic';
import {
  ADJECTIVES,
  ANIMALS,
  canUseChat,
  generateWorkspaceName,
  resolveDefaultOpenIn
} from './nameLogic';

function makeAgent(overrides: Partial<AgentInfo> = {}): AgentInfo {
  return {
    id: 'agy',
    name: 'Antigravity',
    verified: true,
    installed: true,
    version: '1.0.0',
    matches: true,
    chat: { protocol: 'acp', models: [], ack_required: false, ack: false },
    ...overrides
  };
}

describe('generateWorkspaceName', () => {
  it('returns two words from the adjective and animal lists', () => {
    const name = generateWorkspaceName(42);
    const parts = name.split(' ');
    expect(parts).toHaveLength(2);
    expect(ADJECTIVES).toContain(parts[0]);
    expect(ANIMALS).toContain(parts[1]);
  });

  it('is deterministic when given the same seed', () => {
    expect(generateWorkspaceName(12345)).toBe(generateWorkspaceName(12345));
    expect(generateWorkspaceName(1)).not.toBe(generateWorkspaceName(2));
  });
});

describe('resolveDefaultOpenIn', () => {
  it('defaults to terminal when setting is absent', () => {
    expect(resolveDefaultOpenIn(makeAgent(), null)).toBe('terminal');
    expect(resolveDefaultOpenIn(makeAgent(), undefined)).toBe('terminal');
  });

  it('uses chat when setting is chat and agent supports chat', () => {
    expect(resolveDefaultOpenIn(makeAgent(), 'chat')).toBe('chat');
  });

  it('rejects chat when agent has no chat mode', () => {
    const noChat = makeAgent({ id: 'codex', chat: null });
    expect(canUseChat(noChat).allowed).toBe(false);
    expect(resolveDefaultOpenIn(noChat, 'chat')).toBe('terminal');
  });

  it('rejects chat for Claude without ack and allows with ack', () => {
    const claudeNoAck = makeAgent({
      id: 'claude',
      chat: { protocol: 'claude_stream', models: [], ack_required: true, ack: false }
    });
    expect(canUseChat(claudeNoAck)).toEqual({
      allowed: false,
      reason: 'Aktifkan chat Claude di halaman Agent'
    });
    expect(resolveDefaultOpenIn(claudeNoAck, 'chat')).toBe('terminal');

    const claudeAck = makeAgent({
      id: 'claude',
      chat: { protocol: 'claude_stream', models: [], ack_required: true, ack: true }
    });
    expect(canUseChat(claudeAck).allowed).toBe(true);
    expect(resolveDefaultOpenIn(claudeAck, 'chat')).toBe('chat');
  });
});
