<script lang="ts">
  import { tick } from 'svelte';
  import TabAddAgentList from '$lib/components/TabAddAgentList.svelte';
  import TabAddQuickRow from '$lib/components/TabAddQuickRow.svelte';
  import type { AgentInfo } from '$lib/stores/coreLogic';
  import { AGENT_DISPLAY_NAMES } from '$lib/stores/sidebarLogic';

  interface Props {
    open: boolean;
    hasActiveOrch: boolean;
    agents: AgentInfo[];
    onClose: () => void;
    onNewWorkspace: () => void;
    onNewOrchForAgent: (agentId: string, openIn: 'chat' | 'terminal') => void;
    onNewShell: () => void;
    onOpenSettings: () => void;
    onOpenAgents: () => void;
  }

  let {
    open,
    hasActiveOrch,
    agents,
    onClose,
    onNewWorkspace,
    onNewOrchForAgent,
    onNewShell,
    onOpenSettings,
    onOpenAgents
  }: Props = $props();

  let query = $state('');
  let searchEl: HTMLInputElement | undefined = $state();

  const installedAgents = $derived.by(() => {
    const inst = agents.filter((a) => a.installed);
    const base = inst.length > 0 ? inst : agents;
    const q = query.trim().toLowerCase();
    if (!q) return base;
    return base.filter((a) => {
      const label = (AGENT_DISPLAY_NAMES[a.id] ?? a.name).toLowerCase();
      return label.includes(q) || a.id.toLowerCase().includes(q);
    });
  });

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
    }
  }

  function pick(fn: () => void) {
    onClose();
    fn();
  }
</script>

{#if open}
  <div class="menu" role="menu" aria-label="Menu tambah" tabindex="-1" onkeydown={handleKeyDown}>
    <input
      bind:this={searchEl}
      bind:value={query}
      type="text"
      class="search-input"
      placeholder="Cari tab, file, agent…"
      aria-label="Cari tab, file, agent"
    />

    <TabAddQuickRow
      {hasActiveOrch}
      onNewShell={() => pick(onNewShell)}
      onOpenSettings={() => pick(onOpenSettings)}
      onNewWorkspace={() => pick(onNewWorkspace)}
    />

    <div class="sep"></div>

    <TabAddAgentList
      agents={installedAgents}
      onPick={(id, mode) => pick(() => onNewOrchForAgent(id, mode))}
    />

    <div class="sep"></div>

    <button type="button" role="menuitem" class="item muted" onclick={() => pick(onOpenAgents)}>
      Pengaturan agent…
    </button>
  </div>
{/if}

<style>
  .menu {
    position: absolute;
    top: calc(100% + 6px);
    left: 0;
    z-index: 30;
    width: 300px;
    padding: 6px;
    background: #242424;
    border: 1px solid var(--line-strong);
    border-radius: var(--radius-md);
    box-shadow: var(--shadow-popover);
    display: flex;
    flex-direction: column;
    gap: 4px;
    animation: pop-in 100ms ease-out;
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

  .sep {
    height: 1px;
    background: var(--line);
    margin: 2px 0;
  }

  .item {
    width: 100%;
    min-height: 32px;
    padding: 6px 10px;
    border-radius: var(--radius-sm);
    color: var(--muted);
    font-size: 13px;
    display: flex;
    align-items: center;
    text-align: left;
    transition: background 100ms;
  }

  .item:hover {
    background: var(--hover);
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
