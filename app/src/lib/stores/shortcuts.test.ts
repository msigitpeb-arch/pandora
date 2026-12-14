import { describe, expect, it } from 'vitest';
import { resolveGlobalShortcut } from './shortcuts';

describe('resolveGlobalShortcut', () => {
  it('maps Ctrl+K and Meta+K to toggle-palette even inside terminal', () => {
    expect(resolveGlobalShortcut({ ctrlKey: true, metaKey: false, key: 'k' }, false)).toBe(
      'toggle-palette'
    );
    expect(resolveGlobalShortcut({ ctrlKey: false, metaKey: true, key: 'K' }, true)).toBe(
      'toggle-palette'
    );
  });

  it('maps Ctrl+N and Meta+N to new-orch only outside terminal', () => {
    expect(resolveGlobalShortcut({ ctrlKey: true, metaKey: false, key: 'n' }, false)).toBe(
      'new-orch'
    );
    expect(resolveGlobalShortcut({ ctrlKey: false, metaKey: true, key: 'N' }, false)).toBe(
      'new-orch'
    );
    expect(resolveGlobalShortcut({ ctrlKey: true, metaKey: false, key: 'n' }, true)).toBeNull();
  });

  it('returns null without modifier or for unbound keys', () => {
    expect(resolveGlobalShortcut({ ctrlKey: false, metaKey: false, key: 'k' }, false)).toBeNull();
    expect(resolveGlobalShortcut({ ctrlKey: true, metaKey: false, key: 'p' }, false)).toBeNull();
  });
});
