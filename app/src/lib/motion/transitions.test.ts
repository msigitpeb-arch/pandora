import { describe, expect, it } from 'vitest';
import { computePopOffset, pop } from './transitions';

describe('motion transitions', () => {
  it('computes 8px slide offset from the opening side', () => {
    expect(computePopOffset('top', 8)).toEqual({ axis: 'Y', sign: -8 });
    expect(computePopOffset('bottom', 8)).toEqual({ axis: 'Y', sign: 8 });
    expect(computePopOffset('left', 8)).toEqual({ axis: 'X', sign: -8 });
    expect(computePopOffset('right', 8)).toEqual({ axis: 'X', sign: 8 });
  });

  it('produces 150ms opacity, scale 0.95->1, and 8px translate CSS', () => {
    const cfg = pop({} as Element, { side: 'bottom' });
    expect(cfg.duration).toBe(150);
    expect(cfg.css?.(0, 1)).toBe('opacity: 0; transform: scale(0.95) translateY(8px);');
    expect(cfg.css?.(1, 0)).toBe('opacity: 1; transform: scale(1) translateY(0px);');
  });
});
