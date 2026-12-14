export const STREAM_TICK_MS = 60;
export const STREAM_TAIL_LIMIT = 1500;

const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;

export function subscribeStreamTick(listener: () => void): () => void {
  listeners.add(listener);
  if (timer === null && listeners.size > 0) {
    timer = setInterval(() => {
      for (const fn of listeners) fn();
    }, STREAM_TICK_MS);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  };
}

export function activeStreamSubscriberCount(): number {
  return listeners.size;
}

export function advanceRevealedLength(current: number, target: number): number {
  if (current >= target) return target;
  const remaining = target - current;
  const step = Math.max(4, Math.ceil(remaining / 3));
  return Math.min(target, current + step);
}

export function splitStreamingText(
  text: string,
  tailLimit = STREAM_TAIL_LIMIT
): { head: string; tokens: string[] } {
  if (text.length <= tailLimit) {
    return { head: '', tokens: text ? text.split(/(\s+)/) : [] };
  }
  const cut = text.length - tailLimit;
  const head = text.slice(0, cut);
  const tail = text.slice(cut);
  return { head, tokens: tail ? tail.split(/(\s+)/) : [] };
}
