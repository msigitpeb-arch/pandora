import { describe, expect, it } from 'vitest';
import { GHOSTTY_DARK_THEME, TERMINAL_OPTIONS } from './theme';

describe('terminal theme', () => {
  it('uses font 14, lineHeight 1, block cursor, and Ghostty dark palette', () => {
    expect(TERMINAL_OPTIONS.fontSize).toBe(14);
    expect(TERMINAL_OPTIONS.lineHeight).toBe(1);
    expect(TERMINAL_OPTIONS.cursorStyle).toBe('block');
    expect(GHOSTTY_DARK_THEME.background).toBe('#1f1f1f');
    expect(GHOSTTY_DARK_THEME.foreground).toBe('#e5e5e5');
    const ansiKeys = [
      'black',
      'red',
      'green',
      'yellow',
      'blue',
      'magenta',
      'cyan',
      'white',
      'brightBlack',
      'brightRed',
      'brightGreen',
      'brightYellow',
      'brightBlue',
      'brightMagenta',
      'brightCyan',
      'brightWhite'
    ] as const;
    for (const key of ansiKeys) {
      expect(GHOSTTY_DARK_THEME[key]).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });
});
