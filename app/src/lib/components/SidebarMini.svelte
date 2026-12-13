<script lang="ts">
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
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.7"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <rect x="3" y="4" width="18" height="16" rx="2"></rect>
      <path d="M9 4v16"></path>
    </svg>
  </button>

  <button
    type="button"
    class="icon-btn"
    aria-label="Cari (Ctrl K)"
    title="Cari (Ctrl K)"
    onclick={onOpenSearch}
  >
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.7"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <circle cx="11" cy="11" r="7"></circle>
      <path d="m20 20-3.5-3.5"></path>
    </svg>
  </button>

  <div class="divider"></div>

  <button
    type="button"
    class="add-btn"
    aria-label="Orchestrator baru"
    title="Orchestrator baru"
    disabled={!canCreateOrch}
    onclick={onOpenNewOrch}
  >
    +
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
    font-size: 16px;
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
