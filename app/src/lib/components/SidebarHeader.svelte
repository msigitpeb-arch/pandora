<script lang="ts">
  import { PanelLeft, Search } from '@lucide/svelte';

  interface Props {
    onOpenSearch: () => void;
    onCollapse: () => void;
  }

  let { onOpenSearch, onCollapse }: Props = $props();
</script>

<div class="top-row">
  <button type="button" class="search-btn" aria-label="Cari (Ctrl K)" onclick={onOpenSearch}>
    <Search size={16} strokeWidth={1.75} aria-hidden="true" />
    <span class="search-text">Cari</span>
    <kbd class="kbd">Ctrl K</kbd>
  </button>
  <button
    type="button"
    class="collapse-btn"
    aria-label="Perkecil sidebar"
    title="Perkecil sidebar"
    onclick={onCollapse}
  >
    <PanelLeft size={16} strokeWidth={1.75} aria-hidden="true" />
  </button>
</div>

<style>
  .top-row {
    display: flex;
    gap: 6px;
    align-items: center;
  }
  .search-btn {
    flex: 1;
    min-width: 0;
    height: 34px;
    display: flex;
    align-items: center;
    gap: 8px;
    background: var(--bg);
    border: 1px solid var(--line-strong);
    border-radius: 10px;
    color: var(--faint);
    padding: 0 10px;
    font-size: 13px;
    font-family: inherit;
    text-align: left;
  }
  .search-btn:hover {
    border-color: var(--muted);
    color: var(--text);
  }
  .search-text {
    flex: 1;
  }
  .kbd {
    font-family: var(--font-mono);
    font-size: 10.5px;
    color: var(--muted);
    border: 1px solid var(--line-strong);
    border-radius: 5px;
    padding: 0 5px;
    background: var(--side);
  }
  .collapse-btn {
    width: 32px;
    height: 32px;
    flex: none;
    border-radius: 8px;
    color: var(--muted);
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .collapse-btn:hover {
    background: var(--hover);
    color: var(--text);
  }
</style>
