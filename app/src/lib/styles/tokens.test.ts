import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const requiredTokens = [
  '--bg: #0a0a09',
  '--side: #0e0e0d',
  '--raised: #171716',
  '--hover: #1f1f1d',
  '--line: #262521',
  '--line-strong: #33322d',
  '--text: #edebe5',
  '--text-body: #d4d2cb',
  '--muted: #a3a199',
  '--faint: #858379',
  '--accent: #edebe5',
  '--accent-hover: #ffffff',
  '--accent-ink: #121211',
  '--amber: #e2c98f',
  '--amber-bg: #2a2519',
  '--amber-line: #4a4128',
  '--red: #e8a898',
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
