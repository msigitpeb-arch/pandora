<script lang="ts">
  import type { ShowDiscoveredSetting } from '$lib/stores/discoveredWorktreesLogic';

  interface Props {
    showDiscovered: ShowDiscoveredSetting;
    onToggleDiscovered: () => void;
    onRemoveProject: () => void;
    onClose: () => void;
  }

  let { showDiscovered, onToggleDiscovered, onRemoveProject, onClose }: Props = $props();
  let confirming = $state(false);
  let menuEl: HTMLDivElement | undefined = $state();

  $effect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (menuEl && !menuEl.contains(e.target as Node)) onClose();
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  });
</script>

<div
  class="menu"
  role="menu"
  aria-label="Menu project"
  tabindex="-1"
  bind:this={menuEl}
  onkeydown={(e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      onClose();
    }
  }}
>
  <button
    type="button"
    role="menuitem"
    class="item"
    onclick={() => {
      onToggleDiscovered();
      onClose();
    }}
  >
    {showDiscovered === 'shown' ? 'Sembunyikan worktree ditemukan' : 'Tampilkan worktree ditemukan'}
  </button>

  {#if !confirming}
    <button type="button" role="menuitem" class="item danger" onclick={() => (confirming = true)}>
      Hapus dari Pandora
    </button>
  {:else}
    <div class="confirm-box">
      <p class="confirm-text">Hapus project ini dari daftar Pandora?</p>
      <div class="confirm-actions">
        <button type="button" class="btn-sec" onclick={() => (confirming = false)}>Batal</button>
        <button
          type="button"
          class="btn-danger"
          onclick={() => {
            onRemoveProject();
            onClose();
          }}
        >
          Hapus
        </button>
      </div>
    </div>
  {/if}
</div>

<style>
  .menu {
    position: absolute;
    top: calc(100% + 4px);
    right: 0;
    z-index: 30;
    width: 228px;
    padding: 6px;
    background: #242424;
    border: 1px solid var(--line-strong);
    border-radius: var(--radius-md);
    box-shadow: var(--shadow-popover);
    display: flex;
    flex-direction: column;
    gap: 2px;
    animation: pop-in 100ms ease-out;
  }

  .item {
    width: 100%;
    min-height: 32px;
    padding: 6px 10px;
    border-radius: var(--radius-sm);
    color: var(--text);
    font-size: 13px;
    text-align: left;
    transition: background 100ms;
  }

  .item:hover {
    background: var(--hover);
  }

  .item.danger {
    color: var(--red);
  }

  .confirm-box {
    padding: 8px;
    border-top: 1px solid var(--line);
    margin-top: 2px;
  }

  .confirm-text {
    margin: 0 0 8px;
    font-size: 12px;
    color: var(--muted);
  }

  .confirm-actions {
    display: flex;
    justify-content: flex-end;
    gap: 6px;
  }

  .btn-sec,
  .btn-danger {
    height: 26px;
    padding: 0 10px;
    border-radius: var(--radius-sm);
    font-size: 12px;
  }

  .btn-sec {
    background: var(--field);
    border: 1px solid var(--line-strong);
    color: var(--text);
  }

  .btn-danger {
    background: #5a2b25;
    color: var(--text);
  }

  @keyframes pop-in {
    from {
      opacity: 0;
      transform: scale(0.98);
    }
    to {
      opacity: 1;
      transform: scale(1);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .menu {
      animation: none;
    }
  }
</style>
