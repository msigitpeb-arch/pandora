import { cubicOut } from 'svelte/easing';
import type { TransitionConfig } from 'svelte/transition';

export type PopSide = 'top' | 'bottom' | 'left' | 'right';

export interface PopParams {
  side?: PopSide;
  duration?: number;
  distance?: number;
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export function computePopOffset(
  side: PopSide,
  distance: number
): { axis: 'X' | 'Y'; sign: number } {
  if (side === 'top') return { axis: 'Y', sign: -distance };
  if (side === 'bottom') return { axis: 'Y', sign: distance };
  if (side === 'left') return { axis: 'X', sign: -distance };
  return { axis: 'X', sign: distance };
}

export function pop(_node: Element, params: PopParams = {}): TransitionConfig {
  const { side = 'top', duration = 150, distance = 8 } = params;
  if (prefersReducedMotion()) {
    return { duration: 0 };
  }
  const { axis, sign } = computePopOffset(side, distance);
  return {
    duration,
    easing: cubicOut,
    css: (t, u) =>
      `opacity: ${t}; transform: scale(${0.95 + 0.05 * t}) translate${axis}(${u * sign}px);`
  };
}
