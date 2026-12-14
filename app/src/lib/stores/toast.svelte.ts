export type ToastVariant = 'success' | 'info' | 'warning' | 'error';

export interface ToastItem {
  id: number;
  title: string;
  detail?: string;
  variant: ToastVariant;
}

export interface ToastInput {
  title: string;
  detail?: string;
  variant?: ToastVariant;
}

export const TOAST_DURATION_MS = 4000;

function clearToastTimer(timers: Map<number, ReturnType<typeof setTimeout>>, id: number): void {
  const timer = timers.get(id);
  if (timer === undefined) return;
  clearTimeout(timer);
  timers.delete(id);
}

function clearAllTimers(timers: Map<number, ReturnType<typeof setTimeout>>): void {
  for (const timer of timers.values()) clearTimeout(timer);
  timers.clear();
}

function scheduleDismiss(
  timers: Map<number, ReturnType<typeof setTimeout>>,
  id: number,
  dismiss: (id: number) => void
): void {
  timers.set(
    id,
    setTimeout(() => dismiss(id), TOAST_DURATION_MS)
  );
}

function makeToastItem(id: number, input: ToastInput): ToastItem {
  return {
    id,
    title: input.title,
    detail: input.detail,
    variant: input.variant ?? 'success'
  };
}

export function createToastStore() {
  let items = $state<ToastItem[]>([]);
  let nextId = 1;
  const timers = new Map<number, ReturnType<typeof setTimeout>>();

  const dismiss = (id: number): void => {
    clearToastTimer(timers, id);
    items = items.filter((t) => t.id !== id);
  };
  const push = (input: ToastInput): number => {
    const id = nextId++;
    items = [...items, makeToastItem(id, input)];
    scheduleDismiss(timers, id, dismiss);
    return id;
  };
  const clear = (): void => {
    clearAllTimers(timers);
    items = [];
  };
  return {
    get items() {
      return items;
    },
    push,
    dismiss,
    clear
  };
}

export const toastStore = createToastStore();
