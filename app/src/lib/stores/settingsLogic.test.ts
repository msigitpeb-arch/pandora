import { describe, expect, it } from 'vitest';
import {
  DEFAULT_AGENT_SETTING_KEY,
  DEFAULT_APP_SETTINGS,
  agentMonogram,
  agentStatusInfo,
  applyChatAckChange,
  bypassSettingKey,
  chatAckSettingKey,
  extractAgentVersion,
  formatDefaultSkillsDir,
  mergeAgentList,
  missingSkillAgents,
  openInSettingKey,
  parseQuitSetting,
  parseRendererSetting,
  skillChipPrefix,
  validateOpenInSetting,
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

  it('validates open_in chat and resets chat to terminal when ack is disabled', () => {
    expect(openInSettingKey('claude')).toBe('agent.open_in.claude');
    expect(chatAckSettingKey('claude')).toBe('agent.structured_ack.claude');
    expect(DEFAULT_AGENT_SETTING_KEY).toBe('ui.default_agent');

    expect(applyChatAckChange(false, 'chat')).toEqual({ ack: false, openIn: 'terminal' });
    expect(applyChatAckChange(false, 'terminal')).toEqual({ ack: false, openIn: 'terminal' });
    expect(applyChatAckChange(true, 'terminal')).toEqual({ ack: true, openIn: 'terminal' });

    const noChat = {
      id: 'codex',
      name: 'Codex CLI',
      verified: false,
      installed: true,
      version: null,
      matches: true,
      chat: null
    };
    expect(validateOpenInSetting(noChat, 'chat').ok).toBe(false);
    expect(validateOpenInSetting(noChat, 'terminal')).toEqual({ ok: true, value: 'terminal' });

    const claudeNoAck = {
      id: 'claude',
      name: 'Claude Code',
      verified: true,
      installed: true,
      version: null,
      matches: true,
      chat: { protocol: 'claude_stream' as const, models: [], ack_required: true, ack: false }
    };
    expect(validateOpenInSetting(claudeNoAck, 'chat').ok).toBe(false);

    const claudeWithAck = {
      ...claudeNoAck,
      chat: { protocol: 'claude_stream' as const, models: [], ack_required: true, ack: true }
    };
    expect(validateOpenInSetting(claudeWithAck, 'chat')).toEqual({ ok: true, value: 'chat' });
  });
});
