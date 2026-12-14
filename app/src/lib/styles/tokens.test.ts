import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const requiredTokens = [
  '--side: #181818',
  '--bg: #1f1f1f',
  '--pane: #272727',
  '--raised: #2e2e2e',
  '--field: #272727',
  '--hover: #333333',
  '--line: rgba(255, 255, 255, 0.07)',
  '--line-strong: rgba(255, 255, 255, 0.15)',
  '--surface-float: rgba(0, 0, 0, 0.72)',
  '--surface-dialog: rgba(23, 23, 23, 0.96)',
  '--text: #f0f0f0',
  '--text-body: #d9d9d9',
  '--muted: #acacac',
  '--faint: #767676',
  '--accent: #0b7dcd',
  '--accent-hover: #1a8ad9',
  '--accent-ink: #ffffff',
  '--focus: #737373',
  '--scrim: rgba(0, 0, 0, 0.62)',
  '--amber: #e2c98f',
  '--amber-bg: #2c2618',
  '--amber-line: #4a4128',
  '--red: #ff6568',
  '--green: #8fcf8a',
  '--diff-add: #a7d3a1',
  '--diff-del: #ff6568',
  '--status-ongoing: #eab308',
  '--status-asking: #f97316',
  '--brand-orange: #ff6b2c',
  '--radius: 10px',
  '--radius-sm: 6px',
  '--radius-md: 8px',
  '--radius-xl: 14px',
  '--header-h: 36px',
  '--tabbar-h: 32px',
  '--tab-pill-h: 26px',
  '--pane-header-h: 24px',
  '--gap-shell: 6px',
  '--col-read-max: 46rem',
  '--text-2xs: 11px',
  '--text-3xs: 10px',
  '--text-chat-code: 12px',
  '--shadow-dialog: 0 24px 72px rgba(0, 0, 0, 0.55)',
  '--dur-fast: 150ms',
  '--dur-dialog: 200ms',
  '--dur-collapse-in: 200ms',
  '--dur-collapse-out: 180ms',
  '--dur-row: 180ms',
  '--ease-standard: cubic-bezier(0.4, 0, 0.2, 1)',
  '--ease-out-expo: cubic-bezier(0.16, 1, 0.3, 1)'
];

describe('DESIGN.md tokens', () => {
  it('defines all required CSS custom properties without remote URLs', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/lib/styles/tokens.css'), 'utf8');
    for (const token of requiredTokens) {
      expect(css).toContain(token);
    }
    expect(css).not.toMatch(/https?:\/\//);
  });
});
