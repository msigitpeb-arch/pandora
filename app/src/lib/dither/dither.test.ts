import { describe, expect, it } from 'vitest';
import { fieldCellAlpha, hash2d, valueNoise2d } from './dither';

describe('dither algorithms', () => {
  it('produces deterministic noise and Bayer-thresholded field alphas', () => {
    expect(hash2d(12, 24)).toBe(hash2d(12, 24));
    const n = valueNoise2d(1.5, 2.5);
    expect(n).toBeGreaterThanOrEqual(0);
    expect(n).toBeLessThanOrEqual(1);

    let active = 0;
    for (let y = 0; y < 240; y += 6) {
      for (let x = 0; x < 240; x += 6) {
        const a = fieldCellAlpha(x, y, 6);
        expect(a === 0 || (a >= 0.2 && a <= 0.54)).toBe(true);
        if (a > 0) active += 1;
      }
    }
    expect(active).toBeGreaterThan(0);
  });
});
