<script lang="ts">
  import { PanelLeft, Plus, Search } from '@lucide/svelte';
  import type { SidebarRow } from '$lib/stores/sidebarLogic';

  interface Props {
    rows: SidebarRow[];
    canCreateOrch: boolean;
    onExpand: () => void;
    onOpenSearch: () => void;
    onOpenNewOrch: () => void;
    onOpenRow: (row: SidebarRow) => void;
  }

  let { rows, canCreateOrch, onExpand, onOpenSearch, onOpenNewOrch, onOpenRow }: Props = $props();
</script>

<aside class="mini" aria-label="Workspace">
  <button
    type="button"
    class="icon-btn"
    aria-label="Lebarkan sidebar"
    title="Lebarkan sidebar"
    onclick={onExpand}
  >
    <PanelLeft size={18} strokeWidth={1.7} aria-hidden="true" />
  </button>

  <button
    type="button"
    class="icon-btn"
    aria-label="Cari (Ctrl K)"
    title="Cari (Ctrl K)"
    onclick={onOpenSearch}
  >
    <Search size={16} strokeWidth={1.7} aria-hidden="true" />
  </button>

  <div class="divider"></div>

  <button
    type="button"
    class="add-btn"
    aria-label="Workspace baru"
    title="Workspace baru"
    disabled={!canCreateOrch}
    onclick={onOpenNewOrch}
  >
    <Plus size={16} strokeWidth={1.75} aria-hidden="true" />
  </button>

  <div class="list">
    {#each rows as row (`${row.kind}-${row.id}`)}
      <button
        type="button"
        class="pill"
        class:active={row.active}
        class:done={row.done}
        aria-label={row.title}
        title={row.title}
        onclick={() => onOpenRow(row)}
      >
        {row.shortCode}
        <span class="dot" style:background={row.dotColor} aria-hidden="true"></span>
      </button>
    {/each}
  </div>
</aside>

<style>
  .mini {
    width: var(--sidebar-mini-w);
    flex: none;
    background: var(--side);
    border-right: 1px solid var(--line);
    padding: 12px 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
  }

  .icon-btn {
    width: 36px;
    height: 36px;
    border: none;
    border-radius: 9px;
    background: transparent;
    color: var(--muted);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .icon-btn:hover {
    background: var(--hover);
    color: var(--text);
  }

  .divider {
    width: 24px;
    height: 1px;
    background: var(--line);
    margin: 4px 0;
  }

  .add-btn {
    width: 36px;
    height: 36px;
    border: 1px dashed var(--line-strong);
    border-radius: 10px;
    background: transparent;
    color: var(--muted);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .add-btn:hover:not(:disabled) {
    border-color: var(--muted);
    color: var(--text);
  }

  .list {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    overflow-y: auto;
    width: 100%;
  }

  .pill {
    position: relative;
    width: 38px;
    height: 38px;
    border: none;
    border-radius: 10px;
    background: transparent;
    color: var(--text);
    font-size: 11.5px;
    font-family: var(--font-mono);
  }

  .pill:hover,
  .pill.active {
    background: var(--hover);
  }

  .pill.done {
    color: var(--faint);
  }

  .dot {
    position: absolute;
    right: 4px;
    bottom: 4px;
    width: 7px;
    height: 7px;
    border-radius: 50%;
  }
</style>
