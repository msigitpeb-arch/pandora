<script lang="ts">
  import { RefreshCw, Search, X } from '@lucide/svelte';
  import { pickerSearchPlaceholder } from '$lib/stores/agentPickerLogic';

  interface Props {
    query: string;
    activeAgentName?: string;
    inputEl?: HTMLInputElement;
    onRefreshAgents?: () => void;
  }

  let {
    query = $bindable(''),
    activeAgentName,
    inputEl = $bindable(),
    onRefreshAgents
  }: Props = $props();

  const placeholder = $derived(pickerSearchPlaceholder(query, activeAgentName));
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
    {placeholder}
    aria-label={placeholder}
  />
  {#if query.length > 0}
    <button
      type="button"
      class="icon-btn"
      aria-label="Hapus pencarian"
      onclick={() => {
        query = '';
        inputEl?.focus();
      }}
    >
      <X size={14} strokeWidth={1.75} aria-hidden="true" />
    </button>
  {/if}
  {#if onRefreshAgents}
    <button
      type="button"
      class="icon-btn"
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
  .icon-btn {
    width: 24px;
    height: 24px;
    border-radius: var(--radius-sm);
    color: var(--muted);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }
  .icon-btn:hover {
    background: var(--hover);
    color: var(--text);
  }
</style>
