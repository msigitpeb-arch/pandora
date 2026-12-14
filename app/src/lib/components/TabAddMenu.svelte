<script lang="ts">
  import { tick } from 'svelte';

  interface Props {
    open: boolean;
    hasActiveOrch: boolean;
    onClose: () => void;
    onNewWorkspace: () => void;
    onNewShell: () => void;
    onOpenDiff: () => void;
  }

  let { open, hasActiveOrch, onClose, onNewWorkspace, onNewShell, onOpenDiff }: Props = $props();
  let menuEl: HTMLDivElement | undefined = $state();

  function enabledItems(): HTMLButtonElement[] {
    if (!menuEl) return [];
    return [...menuEl.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')];
  }

  $effect(() => {
    if (!open) return;
    void tick().then(() => {
      enabledItems()[0]?.focus();
    });
  });

  function handleKeyDown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const items = enabledItems();
    if (items.length === 0) return;
    e.preventDefault();
    const cur = items.indexOf(document.activeElement as HTMLButtonElement);
    const step = e.key === 'ArrowDown' ? 1 : -1;
    const next = cur < 0 ? 0 : (cur + step + items.length) % items.length;
    items[next].focus();
  }

  function pick(fn: () => void) {
    onClose();
    fn();
  }
</script>

{#if open}
  <div
    class="menu"
    role="menu"
    aria-label="Menu tambah"
    tabindex="-1"
    bind:this={menuEl}
    onkeydown={handleKeyDown}
  >
    <button type="button" role="menuitem" class="item" onclick={() => pick(onNewWorkspace)}>
      Workspace baru
    </button>
    <button
      type="button"
      role="menuitem"
      class="item"
      disabled={!hasActiveOrch}
      title={hasActiveOrch
        ? undefined
        : 'Pilih atau buat orchestrator dulu untuk membuka terminal shell.'}
      onclick={() => pick(onNewShell)}
    >
      Terminal shell
    </button>
    <button
      type="button"
      role="menuitem"
      class="item"
      disabled={!hasActiveOrch}
      title={hasActiveOrch ? undefined : 'Pilih atau buat orchestrator dulu untuk melihat diff.'}
      onclick={() => pick(onOpenDiff)}
    >
      Diff
    </button>
  </div>
{/if}

<style>
  .menu {
    position: absolute;
    top: calc(100% + 6px);
    left: 0;
    z-index: 30;
    min-width: 196px;
    padding: 6px;
    background: var(--raised);
    border: 1px solid var(--line-strong);
    border-radius: var(--radius-md);
    box-shadow: var(--shadow-popover);
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .item {
    width: 100%;
    min-height: 32px;
    padding: 6px 10px;
    border: none;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text);
    font-family: inherit;
    font-size: 13px;
    text-align: left;
  }
  .item:hover:not(:disabled) {
    background: var(--hover);
  }
  .item:focus-visible {
    outline: none;
    background: var(--hover);
    box-shadow: var(--focus-ring);
  }
  .item:disabled {
    color: var(--faint);
    cursor: not-allowed;
  }
</style>
