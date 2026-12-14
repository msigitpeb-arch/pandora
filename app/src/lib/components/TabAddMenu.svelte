<script lang="ts">
  import { Settings } from '@lucide/svelte';
  import { tick } from 'svelte';
  import AgentIcon from '$lib/components/AgentIcon.svelte';
  import TabAddAgentList from '$lib/components/TabAddAgentList.svelte';
  import TabAddQuickRow from '$lib/components/TabAddQuickRow.svelte';
  import { pop } from '$lib/motion/transitions';
  import type { AgentInfo } from '$lib/stores/coreLogic';
  import {
    filterAgentsForMenu,
    filterTabViews,
    type TabRef,
    type TabView
  } from '$lib/stores/tabLogic';

  interface Props {
    open: boolean;
    hasActiveOrch: boolean;
    tabs: TabView[];
    agents: AgentInfo[];
    onClose: () => void;
    onPick: (ref: TabRef) => void;
    onNewOrchForAgent: (agentId: string, openIn: 'chat' | 'terminal') => void;
    onNewShell: () => void;
    onOpenAgents: () => void;
  }

  let {
    open,
    hasActiveOrch,
    tabs,
    agents,
    onClose,
    onPick,
    onNewOrchForAgent,
    onNewShell,
    onOpenAgents
  }: Props = $props();

  let query = $state('');
  let menuEl: HTMLDivElement | undefined = $state();
  let searchEl: HTMLInputElement | undefined = $state();

  const filteredTabs = $derived(query.trim() ? filterTabViews(tabs, query) : []);
  const filteredAgents = $derived(filterAgentsForMenu(agents, query));

  $effect(() => {
    if (!open) return;
    query = '';
    void tick().then(() => searchEl?.focus());
  });

  function handleKeyDown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }
    if (!menuEl) return;
    const items = [
      ...menuEl.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')
    ];
    if (items.length === 0) return;

    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const idx = items.indexOf(document.activeElement as HTMLButtonElement);
      const step = e.key === 'ArrowDown' ? 1 : -1;
      const next = idx < 0 ? 0 : (idx + step + items.length) % items.length;
      items[next].focus();
    } else if (e.key === 'Enter' && document.activeElement === searchEl) {
      e.preventDefault();
      items[0].click();
    }
  }

  function pick(fn: () => void) {
    onClose();
    fn();
  }
</script>

{#if open}
  <div
    class="menu"
    role="menu"
    aria-label="Menu tambah"
    tabindex="-1"
    bind:this={menuEl}
    transition:pop={{ side: 'top', duration: 150 }}
    onkeydown={handleKeyDown}
  >
    <input
      bind:this={searchEl}
      bind:value={query}
      type="text"
      class="search-input"
      placeholder="Cari tab terbuka dan agent…"
      aria-label="Cari tab terbuka dan agent"
    />

    {#if filteredTabs.length > 0}
      <div class="section-head">Tab terbuka</div>
      <div class="tab-results">
        {#each filteredTabs as tab (tab.key)}
          <button
            type="button"
            role="menuitem"
            class="item"
            onclick={() => pick(() => onPick({ kind: tab.kind, id: tab.id }))}
          >
            {#if tab.agent}
              <AgentIcon agent={tab.agent} size={14} />
            {/if}
            <span class="tab-res-label">{tab.label}</span>
          </button>
        {/each}
      </div>
      <div class="sep"></div>
    {/if}

    <TabAddQuickRow {hasActiveOrch} onNewShell={() => pick(onNewShell)} />

    <div class="sep"></div>

    <TabAddAgentList
      agents={filteredAgents}
      onPick={(id, mode) => pick(() => onNewOrchForAgent(id, mode))}
    />

    <div class="sep"></div>

    <button type="button" role="menuitem" class="item muted" onclick={() => pick(onOpenAgents)}>
      <Settings size={14} strokeWidth={1.75} aria-hidden="true" />
      <span>Buka pengaturan agent</span>
    </button>
  </div>
{/if}

<style>
  .menu {
    position: absolute;
    top: calc(100% + 6px);
    left: 0;
    z-index: 30;
    width: 310px;
    padding: 6px;
    background: var(--popover);
    border: 1px solid var(--line-strong);
    border-radius: var(--radius-md);
    box-shadow: var(--shadow-popover);
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .search-input {
    width: 100%;
    height: 32px;
    padding: 0 10px;
    background: var(--field);
    border: 1px solid var(--line-strong);
    border-radius: var(--radius-sm);
    color: var(--text);
    font-size: 13px;
    font-family: inherit;
  }

  .section-head {
    padding: 2px 8px;
    font-size: 11px;
    font-weight: 600;
    color: var(--faint);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }

  .tab-results {
    display: flex;
    flex-direction: column;
    gap: 2px;
    max-height: 120px;
    overflow: auto;
  }

  .tab-res-label {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .sep {
    height: 1px;
    background: var(--line);
    margin: 2px 0;
  }

  .item {
    width: 100%;
    min-height: 30px;
    padding: 5px 10px;
    border-radius: var(--radius-sm);
    color: var(--muted);
    font-size: 12.5px;
    display: flex;
    align-items: center;
    gap: 8px;
    text-align: left;
    transition: background 100ms;
  }

  .item:hover {
    background: var(--hover);
    color: var(--text);
  }
</style>
