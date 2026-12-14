import { describe, expect, it } from 'vitest';
import type { AgentInfo } from './coreLogic';
import {
  buildPickerEntries,
  createPendingSwitch,
  filterPickerEntries,
  formatPillParts,
  shortEffortLabel
} from './agentPickerLogic';

const sampleAgents: AgentInfo[] = [
  {
    id: 'agy',
    name: 'Antigravity',
    verified: true,
    installed: true,
    version: '1.0',
    matches: true,
    chat: {
      protocol: 'acp',
      models: [
        { id: 'gemini-4-hydrogen', name: 'Gemini 4 Hydrogen' },
        { id: 'gemini-4-pro', name: 'Gemini 4 Pro' }
      ],
      effort_values: [
        { id: 'low', name: 'Low' },
        { id: 'medium', name: 'Medium' },
        { id: 'high', name: 'High' },
        { id: 'xhigh', name: 'Extra high' },
        { id: 'max', name: 'Max' }
      ],
      ack_required: false,
      ack: true
    }
  },
  {
    id: 'claude',
    name: 'Claude Code',
    verified: true,
    installed: true,
    version: '2.0',
    matches: true,
    chat: {
      protocol: 'claude_stream',
      models: [{ id: 'claude-opus', name: 'Claude Opus' }],
      effort_values: [{ id: 'medium', name: 'Medium' }],
      ack_required: true,
      ack: false
    }
  },
  {
    id: 'codex',
    name: 'Codex',
    verified: true,
    installed: true,
    version: '0.5',
    matches: true,
    chat: null
  }
];

describe('agentPickerLogic', () => {
  it('filters entries by agent or model query', () => {
    const entries = buildPickerEntries(sampleAgents, 'agy', [], []);
    const byModel = filterPickerEntries(entries, 'hydrogen');
    expect(byModel).toHaveLength(1);
    expect(byModel[0].id).toBe('agy');
    expect(byModel[0].models.map((m) => m.id)).toEqual(['gemini-4-hydrogen']);

    const byAgent = filterPickerEntries(entries, 'claude');
    expect(byAgent).toHaveLength(1);
    expect(byAgent[0].id).toBe('claude');
  });

  it('marks terminal-only agents as non-chat and unacknowledged Claude as locked', () => {
    const entries = buildPickerEntries(sampleAgents, 'agy', [], []);
    const codex = entries.find((e) => e.id === 'codex');
    const claude = entries.find((e) => e.id === 'claude');
    expect(codex?.hasChat).toBe(false);
    expect(claude?.hasChat).toBe(true);
    expect(claude?.ackMissing).toBe(true);
  });

  it('creates pendingSwitch when picking another agent', () => {
    const entries = buildPickerEntries(sampleAgents, 'agy', [], []);
    const claude = entries.find((e) => e.id === 'claude')!;
    const pending = createPendingSwitch(claude, claude.models[0], 'medium');
    expect(pending).toEqual({
      agent: 'claude',
      agentName: 'Claude Code',
      model: 'claude-opus',
      modelName: 'Claude Opus',
      effort: 'medium'
    });
  });

  it('formats pill label and short effort abbreviations', () => {
    expect(shortEffortLabel('low')).toBe('Low');
    expect(shortEffortLabel('medium')).toBe('Med');
    expect(shortEffortLabel('high')).toBe('High');
    expect(shortEffortLabel('xhigh')).toBe('XHigh');
    expect(shortEffortLabel('max')).toBe('Max');

    const pill = formatPillParts(
      [{ id: 'gemini-4-hydrogen', name: 'Gemini 4 Hydrogen' }],
      'gemini-4-hydrogen',
      [{ id: 'medium', name: 'Medium' }],
      'medium',
      'agy'
    );
    expect(pill).toEqual({ model: 'Gemini 4 Hydrogen', effort: 'Med' });
  });
});
