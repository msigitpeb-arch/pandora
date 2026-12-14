<script lang="ts">
  import { ChevronRight, Search } from '@lucide/svelte';
  import type { SettingsSectionId, SettingsSectionMeta } from '$lib/stores/settingsViewLogic';

  let {
    query = $bindable(''),
    visibleNav,
    activeNav,
    onSelect
  }: {
    query?: string;
    visibleNav: SettingsSectionMeta[];
    activeNav: SettingsSectionId;
    onSelect: (id: SettingsSectionId) => void;
  } = $props();
</script>

<aside class="nav-col" aria-label="Navigasi pengaturan">
  <div class="search-box">
    <Search size={14} strokeWidth={1.75} aria-hidden="true" />
    <input
      type="search"
      bind:value={query}
      placeholder="Cari pengaturan"
      aria-label="Cari pengaturan"
    />
  </div>
  <nav class="nav-list">
    {#each visibleNav as item (item.id)}
      <button
        type="button"
        class="nav-item"
        class:active={activeNav === item.id}
        onclick={() => onSelect(item.id)}
      >
        <span>{item.title}</span>
        {#if item.actionOnly}
          <ChevronRight size={14} strokeWidth={1.75} aria-hidden="true" />
        {/if}
      </button>
    {/each}
  </nav>
</aside>

<style>
  .nav-col {
    width: 220px;
    flex: none;
    border-right: 1px solid var(--line);
    padding: 16px 12px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    background: var(--side);
  }
  .search-box {
    display: flex;
    align-items: center;
    gap: 8px;
    height: 32px;
    padding: 0 10px;
    border-radius: var(--radius-md);
    background: var(--field);
    border: 1px solid var(--line-strong);
    color: var(--muted);
  }
  .search-box input {
    flex: 1;
    min-width: 0;
    background: transparent;
    border: none;
    color: var(--text);
    font-size: 12.5px;
    font-family: inherit;
  }
  .search-box input:focus-visible {
    outline: none;
    box-shadow: none;
  }
  .nav-list {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .nav-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    height: 32px;
    padding: 0 10px;
    border-radius: var(--radius-sm);
    font-size: 13px;
    color: var(--muted);
    text-align: left;
  }
  .nav-item:hover,
  .nav-item.active {
    background: var(--hover);
    color: var(--text);
  }
</style>
