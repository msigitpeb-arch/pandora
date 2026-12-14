<script lang="ts">
  import { SquareTerminal } from '@lucide/svelte';

  interface Props {
    hasActiveOrch: boolean;
    onNewShell: () => void;
  }

  let { hasActiveOrch, onNewShell }: Props = $props();
  let rowEl: HTMLDivElement | undefined = $state();

  function handleKeyDown(e: KeyboardEvent) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    if (!rowEl) return;
    const btns = [...rowEl.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
    if (btns.length <= 1) return;
    e.preventDefault();
    const idx = btns.indexOf(document.activeElement as HTMLButtonElement);
    const step = e.key === 'ArrowRight' ? 1 : -1;
    const next = idx < 0 ? 0 : (idx + step + btns.length) % btns.length;
    btns[next].focus();
  }
</script>

<div class="quick-row" role="none" bind:this={rowEl} onkeydown={handleKeyDown}>
  <button
    type="button"
    role="menuitem"
    class="quick-btn"
    disabled={!hasActiveOrch}
    title={hasActiveOrch ? 'Terminal baru' : 'Pilih workspace dulu'}
    aria-label="Terminal baru"
    onclick={onNewShell}
  >
    <SquareTerminal size={16} strokeWidth={1.75} aria-hidden="true" />
    <span>Terminal baru</span>
  </button>
</div>

<style>
  .quick-row {
    display: flex;
    gap: 4px;
  }

  .quick-btn {
    flex: 1;
    height: 32px;
    padding: 0 10px;
    border-radius: var(--radius-sm);
    background: var(--field);
    border: 1px solid var(--line);
    color: var(--text);
    font-size: 12.5px;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    transition: background 100ms;
  }

  .quick-btn:hover:not(:disabled) {
    background: var(--hover);
  }

  .quick-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
</style>
