import { hasTauriRuntime } from '$lib/ipc/client';

export interface DragPoint {
  x: number;
  y: number;
}

export function isPointInsideRect(
  pos: DragPoint,
  rect: Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>,
  devicePixelRatio = 1
): boolean {
  const scale = devicePixelRatio > 0 ? devicePixelRatio : 1;
  const x = pos.x / scale;
  const y = pos.y / scale;
  return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
}

export interface SidebarDragHandlers {
  onOverChange: (over: boolean) => void;
  onDrop: (paths: string[]) => void;
}

export async function subscribeSidebarDragDrop(
  getEl: () => HTMLElement | undefined,
  handlers: SidebarDragHandlers
): Promise<() => void> {
  if (!hasTauriRuntime()) return () => {};
  const { getCurrentWebview } = await import('@tauri-apps/api/webview');
  return getCurrentWebview().onDragDropEvent((event) => {
    const payload = event.payload;
    if (payload.type === 'leave') {
      handlers.onOverChange(false);
      return;
    }
    const el = getEl();
    if (!el) {
      handlers.onOverChange(false);
      return;
    }
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const inside = isPointInsideRect(payload.position, el.getBoundingClientRect(), dpr);
    if (payload.type === 'drop') {
      handlers.onOverChange(false);
      if (inside && payload.paths.length > 0) {
        handlers.onDrop(payload.paths);
      }
      return;
    }
    handlers.onOverChange(inside);
  });
}
