<script lang="ts">
  interface Props {
    query: string;
    inputEl?: HTMLInputElement;
    onRefreshAgents?: () => void;
  }

  let { query = $bindable(''), inputEl = $bindable(), onRefreshAgents }: Props = $props();
</script>

<div class="search-row">
  <svg
    class="search-ic"
    width="15"
    height="15"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.75"
    aria-hidden="true"
  >
    <circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" />
  </svg>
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
      <svg
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.75"
        aria-hidden="true"
      >
        <path d="M21 12a9 9 0 1 1-2.64-6.36" /><path d="M21 3v6h-6" />
      </svg>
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
