export type GlobalShortcutAction = 'toggle-palette' | 'new-orch' | null;

export interface ShortcutEventLike {
  ctrlKey: boolean;
  metaKey: boolean;
  key: string;
}

export function resolveGlobalShortcut(
  e: ShortcutEventLike,
  inTerminal: boolean
): GlobalShortcutAction {
  if (!e.ctrlKey && !e.metaKey) return null;
  const key = e.key.toLowerCase();
  if (key === 'k') return 'toggle-palette';
  if (key === 'n') return inTerminal ? null : 'new-orch';
  return null;
}

export function handleGlobalKeydown(
  e: KeyboardEvent,
  onTogglePalette: () => void,
  onNewOrch: () => void
): void {
  const inTerminal =
    document.activeElement instanceof Element && Boolean(document.activeElement.closest('.xterm'));
  const action = resolveGlobalShortcut(e, inTerminal);
  if (action === 'toggle-palette') {
    e.preventDefault();
    onTogglePalette();
  } else if (action === 'new-orch') {
    e.preventDefault();
    onNewOrch();
  }
}
