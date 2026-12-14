import { describe, expect, it } from 'vitest';
import type { SessionItem } from '$lib/ipc/types';
import {
  formatActivitySummary,
  formatDuration,
  formatModelEffortLabel,
  formatToolGroupSummary,
  formatTurnStatusLabel,
  resolveCollapseOpen,
  resolveTailStatus,
  toggleCollapseState
} from './turnStatusLogic';

describe('turnStatusLogic', () => {
  it('formats duration in Indonesian seconds, minutes, and hours', () => {
    expect(formatDuration(12000)).toBe('12 dtk');
    expect(formatDuration(184000)).toBe('3 mnt 4 dtk');
    expect(formatDuration(3720000)).toBe('1 jam 2 mnt');
    expect(formatDuration(3600000)).toBe('1 jam');
  });

  it('resolves tail status label by priority', () => {
    expect(
      resolveTailStatus({
        stopping: true,
        retryText: 'Dibatasi · coba lagi 5 dtk',
        hasThought: true,
        sessionState: 'starting',
        agentName: 'Claude'
      })
    ).toBe('Menghentikan…');
    expect(
      resolveTailStatus({
        retryText: 'Dibatasi · coba lagi 5 dtk',
        hasThought: true,
        agentName: 'Claude'
      })
    ).toBe('Dibatasi · coba lagi 5 dtk');
    expect(
      resolveTailStatus({ hasThought: true, sessionState: 'working', agentName: 'Claude' })
    ).toBe('Berpikir');
    expect(
      resolveTailStatus({ hasAnyAgentEvent: false, sessionState: 'starting', agentName: 'Claude' })
    ).toBe('Mengirim ke Claude…');
    expect(
      resolveTailStatus({
        hasAnyAgentEvent: true,
        hasOutput: false,
        sessionState: 'working',
        agentName: 'Claude'
      })
    ).toBe('Menunggu Claude…');
    expect(resolveTailStatus({ hasAnyAgentEvent: true, hasOutput: true })).toBe('Bekerja…');
  });

  it('formats activity summary for running, failed, and cancelled', () => {
    expect(formatActivitySummary('failed', 4000)).toBe('Gagal setelah 4 dtk');
    expect(formatActivitySummary('cancelled', 2000)).toBe('Dihentikan setelah 2 dtk');
    expect(formatActivitySummary('running', 3000)).toBe('Bekerja 3 dtk…');
  });

  it('formats model and effort pill label using display names', () => {
    const models = [{ id: 'gemini-4-hydrogen', name: 'Gemini 4 Hydrogen' }];
    const efforts = [
      { id: 'low', name: 'Low' },
      { id: 'medium', name: 'Medium' }
    ];
    expect(formatModelEffortLabel(models, 'gemini-4-hydrogen', efforts, 'medium')).toBe(
      'Gemini 4 Hydrogen · Medium'
    );
    expect(formatModelEffortLabel(models, 'gemini-4-hydrogen', efforts, null)).toBe(
      'Gemini 4 Hydrogen'
    );
    expect(formatModelEffortLabel([], null, [], null)).toBeNull();
  });

  it('formats turn status labels for running and completed', () => {
    expect(formatTurnStatusLabel('running', 0, 'starting', 'Antigravity', false)).toEqual({
      primary: 'Bekerja 0 dtk',
      sub: 'Mengirim ke Antigravity…',
      showSpinner: true
    });
    expect(formatTurnStatusLabel('running', 2000, 'working', 'Antigravity', false)).toEqual({
      primary: 'Bekerja 2 dtk',
      sub: 'Menunggu Antigravity…',
      showSpinner: true
    });
    expect(formatTurnStatusLabel('completed', 4000, 'idle', 'Antigravity', true)).toEqual({
      primary: 'Selesai dalam 4 dtk',
      sub: null,
      showSpinner: false
    });
  });

  it('summarizes tool groups while running and after completion', () => {
    const tools: Extract<SessionItem, { kind: 'tool' }>[] = [
      {
        item_id: 't1',
        seq: 1,
        kind: 'tool',
        tool_id: 'c1',
        title: 'ls',
        tool_kind: 'execute',
        status: 'completed'
      },
      {
        item_id: 't2',
        seq: 2,
        kind: 'tool',
        tool_id: 'c2',
        title: 'pwd',
        tool_kind: 'execute',
        status: 'in_progress'
      }
    ];
    expect(formatToolGroupSummary(tools, true)).toEqual({
      text: 'Menjalankan 2 perintah',
      preview: 'pwd'
    });
    expect(
      formatToolGroupSummary(
        tools.map((t) => ({ ...t, status: 'completed' })),
        false
      )
    ).toEqual({
      text: '2 perintah dijalankan',
      preview: null
    });
  });

  it('resolves and toggles collapse open state from override or default', () => {
    expect(resolveCollapseOpen(null, false)).toBe(false);
    expect(resolveCollapseOpen(undefined, true)).toBe(true);
    expect(resolveCollapseOpen(true, false)).toBe(true);
    expect(resolveCollapseOpen(false, true)).toBe(false);
    expect(toggleCollapseState(null, false)).toBe(true);
    expect(toggleCollapseState(true, false)).toBe(false);
  });
});
