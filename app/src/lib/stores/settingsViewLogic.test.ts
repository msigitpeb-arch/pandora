import { describe, expect, it } from 'vitest';
import { SETTINGS_SECTIONS, matchesSettingLabel, matchesSettingsQuery } from './settingsViewLogic';

describe('settingsViewLogic', () => {
  it('filters sections by title and setting labels', () => {
    expect(SETTINGS_SECTIONS.filter((s) => matchesSettingsQuery(s, '')).length).toBe(
      SETTINGS_SECTIONS.length
    );
    const rendererMatches = SETTINGS_SECTIONS.filter((s) => matchesSettingsQuery(s, 'renderer'));
    expect(rendererMatches.map((s) => s.id)).toEqual(['terminal']);

    const agentMatches = SETTINGS_SECTIONS.filter((s) => matchesSettingsQuery(s, 'bypass'));
    expect(agentMatches.map((s) => s.id)).toEqual(['agent']);

    expect(matchesSettingLabel('Telemetri', 'Privasi & Keamanan', 'telemetri')).toBe(true);
    expect(matchesSettingLabel('Telemetri', 'Privasi & Keamanan', 'renderer')).toBe(false);
  });
});
