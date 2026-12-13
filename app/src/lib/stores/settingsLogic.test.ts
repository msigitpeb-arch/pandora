import { describe, expect, it } from 'vitest';
import {
  DEFAULT_APP_SETTINGS,
  agentMonogram,
  bypassSettingKey,
  mergeAgentList,
  missingSkillAgents,
  parseQuitSetting,
  parseRendererSetting,
  skillChipPrefix,
  type SkillInfo
} from './settingsLogic';

describe('settingsLogic', () => {
  it('keeps bypass key per agent and safe defaults off', () => {
    expect(DEFAULT_APP_SETTINGS.telemetry).toBe(false);
    expect(DEFAULT_APP_SETTINGS.renderer).toBe('auto');
    expect(DEFAULT_APP_SETTINGS.convertOffice).toBe(true);
    expect(DEFAULT_APP_SETTINGS.warnSensitive).toBe(true);
    expect(bypassSettingKey('claude')).toBe('agent.bypass.claude');
    expect(agentMonogram('codex')).toBe('X');
  });

  it('computes missing skill agents and merges detected agents cleanly', () => {
    const skill: SkillInfo = {
      name: 'antislop',
      hash: 'abc123',
      agents: { claude: 'installed', agy: 'not_installed', opencode: 'modified' }
    };
    expect(missingSkillAgents(skill)).toEqual(['agy', 'opencode']);
    expect(skillChipPrefix('installed')).toBe('✓');
    expect(skillChipPrefix('modified')).toBe('!');
    expect(mergeAgentList([]).length).toBe(5);
    expect(parseRendererSetting('webgl')).toBe('webgl');
    expect(parseRendererSetting('invalid')).toBe('auto');
    expect(parseQuitSetting('tidak')).toBe('tidak');
  });
});
