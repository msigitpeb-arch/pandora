import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createToastStore, TOAST_DURATION_MS } from './toast.svelte';

describe('toast store', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('pushes toast and auto-dismisses after 4000 ms', () => {
    const store = createToastStore();
    store.push({ title: 'Project ditambahkan', detail: 'pandora' });
    expect(store.items).toHaveLength(1);
    expect(store.items[0].title).toBe('Project ditambahkan');

    vi.advanceTimersByTime(TOAST_DURATION_MS - 1);
    expect(store.items).toHaveLength(1);

    vi.advanceTimersByTime(1);
    expect(store.items).toHaveLength(0);
  });

  it('dismisses toast manually and clears timer', () => {
    const store = createToastStore();
    const id1 = store.push({ title: 'Satu' });
    const id2 = store.push({ title: 'Dua' });
    expect(store.items).toHaveLength(2);

    store.dismiss(id1);
    expect(store.items).toHaveLength(1);
    expect(store.items[0].id).toBe(id2);

    store.clear();
    expect(store.items).toHaveLength(0);
  });
});
