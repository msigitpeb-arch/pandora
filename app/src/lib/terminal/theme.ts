import type { ITheme, ITerminalOptions } from '@xterm/xterm';

export const GHOSTTY_DARK_THEME: ITheme = {
  background: '#1f1f1f',
  foreground: '#e5e5e5',
  cursor: '#e5e5e5',
  cursorAccent: '#1f1f1f',
  selectionBackground: '#333333',
  selectionForeground: '#e5e5e5',
  black: '#1f1f1f',
  red: '#ff6568',
  green: '#8fcf8a',
  yellow: '#e2c98f',
  blue: '#5ea1ff',
  magenta: '#c3b4e6',
  cyan: '#70d6d6',
  white: '#e5e5e5',
  brightBlack: '#767676',
  brightRed: '#ff8587',
  brightGreen: '#a7e3a1',
  brightYellow: '#f2dc9b',
  brightBlue: '#82b7ff',
  brightMagenta: '#d7cbf2',
  brightCyan: '#94e6e6',
  brightWhite: '#ffffff'
};

export const TERMINAL_OPTIONS: ITerminalOptions = {
  fontFamily: "'Geist Mono', ui-monospace, monospace",
  fontSize: 14,
  lineHeight: 1,
  cursorStyle: 'block',
  cursorBlink: true,
  theme: GHOSTTY_DARK_THEME
};
