import { describe, expect, it, vi } from 'vitest';
import type { AgentInfo, ProjectInfo } from '$lib/stores/coreLogic';
import {
  buildCreateOrchOptions,
  buildSmartSuggestions,
  isSubmitShortcut,
  pickInitialProjectValue,
  resolveInitialAgent,
  submitExistingOrch,
  submitNewOrch
} from './newOrchLogic';

const proj = (id: number): ProjectInfo => ({
  id,
  name: `p${id}`,
  path: `/p${id}`,
  created_at: 0,
  branch: 'main',
  dirty: false
});

const agent = (id: string): AgentInfo => ({
  id,
  name: id,
  verified: true,
  installed: true,
  version: null,
  matches: true,
  effort_values: []
});

describe('newOrchLogic', () => {
  it('picks active project, then first project, else empty string', () => {
    expect(pickInitialProjectValue(proj(2), [proj(1), proj(2)])).toBe('2');
    expect(pickInitialProjectValue(null, [proj(1)])).toBe('1');
    expect(pickInitialProjectValue(null, [])).toBe('');
  });

  it('resolves initial agent in priority: default > last > first, ignoring unknown', () => {
    const list = [agent('codex'), agent('gemini'), agent('agy')];
    expect(resolveInitialAgent(list, 'agy', 'gemini', ['claude'])).toBe('agy');
    expect(resolveInitialAgent(list, 'missing', 'gemini', ['claude'])).toBe('gemini');
    expect(resolveInitialAgent(list, null, 'gemini', ['claude'])).toBe('gemini');
    expect(resolveInitialAgent(list, 'missing', 'also-missing', ['claude'])).toBe('codex');
    expect(resolveInitialAgent(list, null, null, ['claude'])).toBe('codex');
    expect(resolveInitialAgent([], null, null, ['agy', 'claude'])).toBe('agy');
  });

  it('submits existing project with base branch and settings', async () => {
    const onAddProject = vi.fn();
    const saveLastAgent = vi.fn().mockResolvedValue(undefined);
    const onCreate = vi.fn().mockResolvedValue(undefined);
    const id = await submitNewOrch(
      {
        isNewProject: false,
        newPath: '',
        newName: '',
        selectedProjectValue: '5',
        selectedBranch: 'dev',
        selectedAgent: 'claude',
        effectiveTitle: 'swift-fox',
        openIn: 'chat',
        model: 'sonnet',
        effort: ''
      },
      { onAddProject, saveLastAgent, onCreate }
    );
    expect(id).toBe(5);
    expect(onAddProject).not.toHaveBeenCalled();
    expect(saveLastAgent).toHaveBeenCalledWith('claude');
    expect(onCreate).toHaveBeenCalledWith(5, 'claude', 'swift-fox', {
      base: 'dev',
      openIn: 'chat',
      model: 'sonnet',
      effort: undefined
    });
  });

  it('adds new project first when isNewProject is true', async () => {
    const onAddProject = vi.fn().mockResolvedValue(proj(9));
    const saveLastAgent = vi.fn().mockResolvedValue(undefined);
    const onCreate = vi.fn().mockResolvedValue(undefined);
    const id = await submitNewOrch(
      {
        isNewProject: true,
        newPath: ' D:\\repo ',
        newName: ' ',
        selectedProjectValue: '__new__',
        selectedBranch: 'ignored',
        selectedAgent: 'codex',
        effectiveTitle: 'calm-owl',
        openIn: 'terminal',
        model: '',
        effort: 'high'
      },
      { onAddProject, saveLastAgent, onCreate }
    );
    expect(id).toBe(9);
    expect(onAddProject).toHaveBeenCalledWith('D:\\repo', undefined);
    expect(onCreate).toHaveBeenCalledWith(9, 'codex', 'calm-owl', {
      base: undefined,
      openIn: 'terminal',
      model: undefined,
      effort: 'high'
    });
  });

  it('builds smart suggestions with matching branches and create-new option', () => {
    expect(buildSmartSuggestions('   ', ['main', 'fix-login'])).toEqual([]);
    const res = buildSmartSuggestions('fix-login', [
      'main',
      'fix-login-oauth',
      'feat/ui',
      'origin/fix-login'
    ]);
    expect(res).toEqual([
      { kind: 'branch', value: 'fix-login-oauth', label: 'fix-login-oauth' },
      { kind: 'branch', value: 'origin/fix-login', label: 'origin/fix-login' },
      { kind: 'create', value: 'fix-login', label: 'Buat branch baru fix-login' }
    ]);
  });

  it('detects Ctrl/Cmd+Enter submit shortcut and builds create options', () => {
    expect(isSubmitShortcut({ ctrlKey: true, metaKey: false, key: 'Enter' })).toBe(true);
    expect(isSubmitShortcut({ ctrlKey: false, metaKey: true, key: 'Enter' })).toBe(true);
    expect(isSubmitShortcut({ ctrlKey: false, metaKey: false, key: 'Enter' })).toBe(false);
    expect(isSubmitShortcut({ ctrlKey: true, metaKey: false, key: 'Escape' })).toBe(false);

    expect(buildCreateOrchOptions('', 'terminal', '', '', '   ')).toEqual({
      base: undefined,
      openIn: 'terminal',
      model: undefined,
      effort: undefined,
      titleAuto: true
    });
    expect(buildCreateOrchOptions('main', 'chat', 'sonnet', 'high', 'Custom')).toEqual({
      base: 'main',
      openIn: 'chat',
      model: 'sonnet',
      effort: 'high',
      titleAuto: false
    });
  });

  it('submits existing orchestrator with titleAuto derived from raw title', async () => {
    const onAddProject = vi.fn();
    const saveLastAgent = vi.fn().mockResolvedValue(undefined);
    const onCreate = vi.fn().mockResolvedValue(undefined);
    const id = await submitExistingOrch(
      {
        selectedProjectValue: '7',
        selectedBranch: 'main',
        selectedAgent: 'agy',
        effectiveTitle: 'swift-fox',
        title: '',
        openIn: 'chat',
        model: '',
        effort: ''
      },
      { onAddProject, saveLastAgent, onCreate }
    );
    expect(id).toBe(7);
    expect(onCreate).toHaveBeenCalledWith(7, 'agy', 'swift-fox', {
      base: 'main',
      openIn: 'chat',
      model: undefined,
      effort: undefined,
      titleAuto: true
    });
  });
});
