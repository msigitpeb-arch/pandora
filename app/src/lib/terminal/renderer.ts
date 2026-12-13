import type { Terminal } from '@xterm/xterm';
import { WebglAddon } from '@xterm/addon-webgl';

export type RendererKind = 'webgl' | 'dom';
export type RendererPreference = 'auto' | 'webgl' | 'dom';

export function resolveRenderer(
  pref: RendererPreference = 'auto',
  userAgent = typeof navigator !== 'undefined' ? navigator.userAgent : ''
): RendererKind {
  if (pref === 'dom' || pref === 'webgl') {
    return pref;
  }
  return /linux/i.test(userAgent) ? 'dom' : 'webgl';
}

export function attachRenderer(
  term: Terminal,
  kind: RendererKind,
  onFallback?: () => void
): () => void {
  if (kind === 'dom') {
    return () => {};
  }
  try {
    const addon = new WebglAddon();
    addon.onContextLoss(() => {
      addon.dispose();
      onFallback?.();
    });
    term.loadAddon(addon);
    return () => {
      addon.dispose();
    };
  } catch {
    onFallback?.();
    return () => {};
  }
}

export function decodeBase64Bytes(b64: string): Uint8Array {
  if (!b64) return new Uint8Array(0);
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}
