import { describe, expect, it } from 'vitest';
import type { SessionItem } from '$lib/ipc/types';
import { classifyToolKind, getToolMeta, summarizeToolRun } from './toolLogic';

type ToolItem = Extract<SessionItem, { kind: 'tool' }>;

function makeTool(
  id: string,
  tool_kind: string,
  status: ToolItem['status'] = 'completed',
  title = 'item'
): ToolItem {
  return { item_id: id, seq: 1, kind: 'tool', tool_id: id, tool_kind, status, title };
}

describe('toolLogic', () => {
  it('maps tool kinds to categories and icons', () => {
    expect(classifyToolKind('read')).toBe('read');
    expect(getToolMeta('read').icon).toBe('eye');
    expect(getToolMeta('grep').icon).toBe('search');
    expect(getToolMeta('ls').icon).toBe('folder');
    expect(getToolMeta('execute').icon).toBe('terminal');
    expect(getToolMeta('write').icon).toBe('pencil');
    expect(getToolMeta('web_search').icon).toBe('globe');
    expect(getToolMeta('mcp').icon).toBe('plug');
    expect(getToolMeta('subagent').icon).toBe('bot');
    expect(getToolMeta('plan').icon).toBe('list-checks');
    expect(getToolMeta('thought').icon).toBe('brain');
    expect(getToolMeta('unknown_tool').icon).toBe('wrench');
  });

  it('summarizes homogeneous tool runs when running, completed, and failed', () => {
    const reading = [makeTool('1', 'read', 'in_progress', 'a.ts')];
    expect(summarizeToolRun(reading, true)).toMatchObject({
      text: 'Membaca…',
      icon: 'eye',
      active: true
    });

    const readDone = [makeTool('1', 'read'), makeTool('2', 'read'), makeTool('3', 'read')];
    expect(summarizeToolRun(readDone, false)).toMatchObject({
      text: 'Membaca 3 file',
      icon: 'eye',
      active: false,
      failed: false
    });

    const cmdDone = [makeTool('1', 'execute'), makeTool('2', 'execute')];
    expect(summarizeToolRun(cmdDone, false)).toMatchObject({
      text: 'Menjalankan 2 perintah',
      icon: 'terminal'
    });

    const editDone = [makeTool('1', 'edit'), makeTool('2', 'write')];
    expect(summarizeToolRun(editDone, false)).toMatchObject({
      text: 'Mengubah 2 file',
      icon: 'pencil'
    });

    const searchDone = [makeTool('1', 'search')];
    expect(summarizeToolRun(searchDone, false)).toMatchObject({
      text: 'Mencari 1 kali',
      icon: 'search'
    });

    const planDone = [makeTool('1', 'plan')];
    expect(summarizeToolRun(planDone, false)).toMatchObject({
      text: 'Memperbarui rencana',
      icon: 'list-checks'
    });

    const readFailed = [makeTool('1', 'read', 'failed')];
    expect(summarizeToolRun(readFailed, false)).toMatchObject({
      text: 'Gagal membaca…',
      failed: true
    });

    const cmdFailed = [makeTool('1', 'execute', 'failed')];
    expect(summarizeToolRun(cmdFailed, false)).toMatchObject({
      text: 'Gagal menjalankan…',
      failed: true
    });
  });

  it('summarizes mixed tool runs as N langkah', () => {
    const mixed = [makeTool('1', 'read'), makeTool('2', 'execute'), makeTool('3', 'edit')];
    expect(summarizeToolRun(mixed, false)).toMatchObject({
      text: '3 langkah',
      icon: 'wrench',
      active: false
    });
  });
});
