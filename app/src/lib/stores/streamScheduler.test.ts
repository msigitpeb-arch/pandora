import { describe, expect, it, vi } from 'vitest';
import {
  activeStreamSubscriberCount,
  advanceRevealedLength,
  splitStreamingText,
  STREAM_TICK_MS,
  subscribeStreamTick
} from './streamScheduler';

describe('streamScheduler', () => {
  it('shares a single 60ms interval across subscribers and cleans up', () => {
    vi.useFakeTimers();
    const a = vi.fn();
    const b = vi.fn();
    const unsubA = subscribeStreamTick(a);
    const unsubB = subscribeStreamTick(b);
    expect(activeStreamSubscriberCount()).toBe(2);

    vi.advanceTimersByTime(STREAM_TICK_MS * 2);
    expect(a).toHaveBeenCalledTimes(2);
    expect(b).toHaveBeenCalledTimes(2);

    unsubA();
    expect(activeStreamSubscriberCount()).toBe(1);
    unsubB();
    expect(activeStreamSubscriberCount()).toBe(0);

    vi.advanceTimersByTime(STREAM_TICK_MS * 2);
    expect(a).toHaveBeenCalledTimes(2);
    expect(b).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it('splits only the last 1500 characters into word tokens', () => {
    const long = 'a'.repeat(1600) + ' halo dunia';
    const res = splitStreamingText(long, 1500);
    expect(res.head.length).toBe(long.length - 1500);
    expect(res.tokens.join('')).toBe(long.slice(long.length - 1500));
    expect(res.tokens.slice(-3)).toEqual(['halo', ' ', 'dunia']);
  });

  it('advances revealed length progressively toward target', () => {
    expect(advanceRevealedLength(0, 30)).toBe(10);
    expect(advanceRevealedLength(28, 30)).toBe(30);
    expect(advanceRevealedLength(30, 30)).toBe(30);
  });
});
