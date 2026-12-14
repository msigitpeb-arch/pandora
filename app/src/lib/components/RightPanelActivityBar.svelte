<script lang="ts">
  import { Files, GitBranch, ListChecks } from '@lucide/svelte';

  type TabId = 'files' | 'changes' | 'tasks';

  let {
    tabs,
    tab = $bindable()
  }: {
    tabs: { id: TabId; label: string }[];
    tab: TabId;
  } = $props();
</script>

<div class="activity-bar" role="tablist" aria-orientation="vertical" aria-label="Isi panel project">
  {#each tabs as item (item.id)}
    <button
      type="button"
      role="tab"
      aria-selected={tab === item.id}
      aria-label={item.label}
      title={item.label}
      class="act-btn"
      class:active={tab === item.id}
      onclick={() => (tab = item.id)}
    >
      {#if item.id === 'files'}
        <Files size={16} strokeWidth={1.75} aria-hidden="true" />
      {:else if item.id === 'changes'}
        <GitBranch size={16} strokeWidth={1.75} aria-hidden="true" />
      {:else}
        <ListChecks size={16} strokeWidth={1.75} aria-hidden="true" />
      {/if}
    </button>
  {/each}
</div>

<style>
  .activity-bar {
    width: 36px;
    flex: none;
    border-left: 1px solid var(--line);
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 6px 0;
    gap: 4px;
  }
  .act-btn {
    width: 28px;
    height: 28px;
    border-radius: var(--radius-sm);
    color: var(--muted);
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }
  .act-btn:hover {
    color: var(--text);
    background: var(--hover);
  }
  .act-btn.active {
    background: var(--hover);
    color: var(--text);
  }
</style>
