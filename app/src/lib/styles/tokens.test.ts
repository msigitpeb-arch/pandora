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
  '--line: #2e2e2e',
  '--line-strong: #3a3a3a',
  '--text: #ececec',
  '--text-body: #d9d9d9',
  '--muted: #9b9b9b',
  '--faint: #767676',
  '--accent: #0b7dcd',
  '--accent-hover: #1a8ad9',
  '--accent-ink: #ffffff',
  '--focus: #2b8be0',
  '--scrim: rgba(0, 0, 0, 0.62)',
  '--amber: #e2c98f',
  '--amber-bg: #2c2618',
  '--amber-line: #4a4128',
  '--red: #e8a898',
  '--green: #8fcf8a',
  '--diff-add: #a7d3a1',
  '--diff-del: #e8a898',
  '--brand-orange: #ff6b2c'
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
