import { describe, expect, it } from 'vitest';
import type { SessionItem } from '$lib/ipc/types';
import { formatDuration, groupTurns, upsertItem } from './sessionLogic';

describe('sessionLogic', () => {
  it('groups single completed turn with activity, answer, and duration from turn_end', () => {
    let items: SessionItem[] = [
      { item_id: 'u1', seq: 1, kind: 'user', text: 'Baca file' },
      { item_id: 'th1', seq: 2, kind: 'thought', text: 'Memeriksa struktur' },
      {
        item_id: 'tl1',
        seq: 3,
        kind: 'tool',
        tool_id: 'call-1',
        title: 'Read 1 file',
        tool_kind: 'read',
        status: 'in_progress'
      }
    ];
    items = upsertItem(items, {
      item_id: 'tl1',
      seq: 3,
      kind: 'tool',
      tool_id: 'call-1',
      title: 'Read 1 file',
      tool_kind: 'read',
      status: 'completed'
    });
    items = upsertItem(items, { item_id: 'a1', seq: 4, kind: 'agent', text: 'Selesai dibaca.' });
    items = upsertItem(items, {
      item_id: 'e1',
      seq: 5,
      kind: 'turn_end',
      stop_reason: 'end_turn',
      duration_ms: 7000
    });

    const turns = groupTurns(items);
    expect(turns).toHaveLength(1);
    expect(turns[0].activity).toHaveLength(2);
    expect(turns[0].activity[1]).toMatchObject({ kind: 'tool', status: 'completed' });
    expect(turns[0].answer).toHaveLength(1);
    expect(turns[0].durationMs).toBe(7000);
    expect(turns[0].running).toBe(false);
  });

  it('tracks pending permission and moves it to activity once allowed', () => {
    const base: SessionItem[] = [
      { item_id: 'u1', seq: 1, kind: 'user', text: 'Jalankan test' },
      {
        item_id: 'p1',
        seq: 2,
        kind: 'permission',
        request_id: 'req-1',
        title: 'Bash: cargo test',
        options: [
          { id: 'allow', name: 'Izinkan', kind: 'allow_once' },
          { id: 'deny', name: 'Tolak', kind: 'reject_once' }
        ],
        status: 'pending'
      }
    ];

    const pendingTurns = groupTurns(base);
    expect(pendingTurns[0].pendingPermission?.request_id).toBe('req-1');
    expect(pendingTurns[0].activity).toHaveLength(0);

    const answered = upsertItem(base, {
      item_id: 'p1',
      seq: 2,
      kind: 'permission',
      request_id: 'req-1',
      title: 'Bash: cargo test',
      options: [
        { id: 'allow', name: 'Izinkan', kind: 'allow_once' },
        { id: 'deny', name: 'Tolak', kind: 'reject_once' }
      ],
      status: 'allowed',
      chosen: 'allow'
    });

    const answeredTurns = groupTurns(answered);
    expect(answeredTurns[0].pendingPermission).toBeNull();
    expect(answeredTurns[0].activity).toHaveLength(1);
    expect(answeredTurns[0].activity[0]).toMatchObject({ kind: 'permission', status: 'allowed' });
  });

  it('separates consecutive turns and marks turn without turn_end as running', () => {
    const items: SessionItem[] = [
      { item_id: 'u1', seq: 1, kind: 'user', text: 'Satu' },
      { item_id: 'a1', seq: 2, kind: 'agent', text: 'Jawab satu' },
      { item_id: 'e1', seq: 3, kind: 'turn_end', stop_reason: 'end_turn', duration_ms: 2000 },
      { item_id: 'u2', seq: 4, kind: 'user', text: 'Dua' },
      { item_id: 'th2', seq: 5, kind: 'thought', text: 'Lagi mikir' }
    ];

    const turns = groupTurns(items, { u2: 1000 }, 4500);
    expect(turns).toHaveLength(2);
    expect(turns[0].running).toBe(false);
    expect(turns[1].running).toBe(true);
    expect(turns[1].durationMs).toBe(3500);
  });

  it('replaces item with same item_id and keeps seq ordering', () => {
    let items: SessionItem[] = [
      { item_id: 'b', seq: 3, kind: 'agent', text: 'awal' },
      { item_id: 'a', seq: 1, kind: 'user', text: 'halo' }
    ];
    items = upsertItem(items, { item_id: 'b', seq: 2, kind: 'agent', text: 'revisi' });
    expect(items.map((i) => i.item_id)).toEqual(['a', 'b']);
    expect(items[1]).toMatchObject({ text: 'revisi', seq: 2 });
  });

  it('formats duration in Indonesian seconds and minutes', () => {
    expect(formatDuration(7000)).toBe('7 dtk');
    expect(formatDuration(65000)).toBe('1 mnt 5 dtk');
  });
});
