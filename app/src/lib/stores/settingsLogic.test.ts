import { describe, expect, it } from 'vitest';
import {
  DEFAULT_APP_SETTINGS,
  agentMonogram,
  agentStatusInfo,
  bypassSettingKey,
  extractAgentVersion,
  formatDefaultSkillsDir,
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

  it('extracts version numbers, flags mismatch, and formats default skills dir', () => {
    expect(extractAgentVersion('2.1.224 (Claude Code)')).toBe('2.1.224');
    expect(extractAgentVersion('0.66.0 (Antigravity 1.4.12)')).toBe('0.66.0');
    expect(extractAgentVersion('opencode v1.2.3')).toBe('1.2.3');
    expect(extractAgentVersion(null)).toBeNull();
    expect(
      agentStatusInfo({
        id: 'gemini',
        name: 'Gemini CLI',
        verified: false,
        installed: true,
        version: '0.66.0 (Antigravity 1.4.12)',
        matches: false
      })
    ).toEqual({ text: 'versi tidak cocok / bukan CLI resmi', mismatch: true });
    expect(formatDefaultSkillsDir('C:\\Users\\Veng\\AppData\\Local\\pandora')).toBe(
      'C:\\Users\\Veng\\AppData\\Local\\pandora\\skills'
    );
  });
});
