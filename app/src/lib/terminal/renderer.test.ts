import { describe, expect, it } from 'vitest';
import { decodeBase64Bytes, resolveRenderer } from './renderer';

describe('terminal renderer helpers', () => {
  it('picks webgl on Windows/macOS and dom on Linux when auto', () => {
    expect(resolveRenderer('auto', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('webgl');
    expect(resolveRenderer('auto', 'Mozilla/5.0 (Macintosh; Intel Mac OS X)')).toBe('webgl');
    expect(resolveRenderer('auto', 'Mozilla/5.0 (X11; Linux x86_64)')).toBe('dom');
    expect(resolveRenderer('dom', 'Mozilla/5.0 (Windows NT 10.0)')).toBe('dom');
    expect(resolveRenderer('webgl', 'Mozilla/5.0 (X11; Linux x86_64)')).toBe('webgl');
  });

  it('decodes base64 output payloads to Uint8Array', () => {
    const bytes = decodeBase64Bytes('aGVsbG8=');
    expect(Array.from(bytes)).toEqual([104, 101, 108, 108, 111]);
    expect(decodeBase64Bytes('').length).toBe(0);
  });
});
