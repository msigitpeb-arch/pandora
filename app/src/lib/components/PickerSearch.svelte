<script lang="ts">
  import { RefreshCw, Search } from '@lucide/svelte';

  interface Props {
    query: string;
    inputEl?: HTMLInputElement;
    onRefreshAgents?: () => void;
  }

  let { query = $bindable(''), inputEl = $bindable(), onRefreshAgents }: Props = $props();
</script>

<div class="search-row">
  <span class="search-ic" aria-hidden="true">
    <Search size={15} strokeWidth={1.75} />
  </span>
  <input
    bind:this={inputEl}
    bind:value={query}
    type="text"
    class="search-in"
    placeholder="Cari semua agent dan model…"
    aria-label="Cari semua agent dan model"
  />
  {#if onRefreshAgents}
    <button
      type="button"
      class="refresh-btn"
      aria-label="Muat ulang daftar agent"
      onclick={onRefreshAgents}
    >
      <RefreshCw size={14} strokeWidth={1.75} aria-hidden="true" />
    </button>
  {/if}
</div>

<style>
  .search-row {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 12px;
    border-bottom: 1px solid var(--line);
  }
  .search-ic {
    color: var(--faint);
    display: inline-flex;
    flex-shrink: 0;
  }
  .search-in {
    flex: 1;
    min-width: 0;
    background: transparent;
    border: none;
    color: var(--text);
    font-size: 13px;
    font-family: inherit;
  }
  .search-in:focus-visible {
    outline: none;
    box-shadow: none;
  }
  .refresh-btn {
    width: 28px;
    height: 28px;
    border-radius: var(--radius-sm);
    color: var(--muted);
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }
  .refresh-btn:hover {
    background: var(--hover);
    color: var(--text);
  }
</style>
