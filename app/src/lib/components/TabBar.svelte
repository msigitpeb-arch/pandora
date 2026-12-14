<script lang="ts">
  import { Plus } from '@lucide/svelte';
  import TabAddMenu from '$lib/components/TabAddMenu.svelte';
  import TabPill from '$lib/components/TabPill.svelte';
  import type { AgentInfo } from '$lib/stores/coreLogic';
  import type { TabRef, TabView } from '$lib/stores/tabLogic';

  interface Props {
    tabs: TabView[];
    showTermToggle: boolean;
    showOrchTerm: boolean;
    canNewTab: boolean;
    hasActiveOrch: boolean;
    agents: AgentInfo[];
    onPick: (ref: TabRef) => void;
    onClose: (ref: TabRef) => void;
    onNewTab: () => void;
    onNewOrchForAgent: (agentId: string, openIn: 'chat' | 'terminal') => void;
    onNewShell: () => void;
    onOpenSettings: () => void;
    onOpenAgents: () => void;
    onToggleTerm: () => void;
  }

  let {
    tabs,
    showTermToggle,
    showOrchTerm,
    canNewTab,
    hasActiveOrch,
    agents,
    onPick,
    onClose,
    onNewTab,
    onNewOrchForAgent,
    onNewShell,
    onOpenSettings,
    onOpenAgents,
    onToggleTerm
  }: Props = $props();

  let menuOpen = $state(false);
  let addWrap: HTMLDivElement | undefined = $state();
  let addBtn: HTMLButtonElement | undefined = $state();

  $effect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (addWrap && !addWrap.contains(e.target as Node)) menuOpen = false;
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  });

  function closeMenu(refocus = false) {
    menuOpen = false;
    if (refocus) addBtn?.focus();
  }
</script>

<div class="tabbar" role="region" aria-label="Bar tab">
  <div class="tablist" role="tablist" aria-label="Tab terbuka">
    {#each tabs as tab (tab.key)}
      <TabPill {tab} {onPick} {onClose} />
    {/each}
  </div>

  <div class="add-wrap" bind:this={addWrap}>
    <button
      type="button"
      class="new-tab"
      aria-label="Menu tambah tab"
      aria-haspopup="menu"
      aria-expanded={menuOpen}
      title="Tambah"
      disabled={!canNewTab}
      bind:this={addBtn}
      onclick={() => (menuOpen = !menuOpen)}
    >
      <Plus size={16} strokeWidth={1.75} aria-hidden="true" />
    </button>
    <TabAddMenu
      open={menuOpen}
      {hasActiveOrch}
      {agents}
      onClose={() => closeMenu(true)}
      onNewWorkspace={onNewTab}
      {onNewOrchForAgent}
      {onNewShell}
      {onOpenSettings}
      {onOpenAgents}
    />
  </div>

  <div class="spacer"></div>

  {#if showTermToggle}
    <button type="button" class="term-toggle" onclick={onToggleTerm}>
      {showOrchTerm ? 'Tampilan chat' : 'Lihat terminal'}
    </button>
  {/if}
</div>

<style>
  .tabbar {
    position: relative;
    z-index: 5;
    height: var(--tabbar-h);
    flex: none;
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 0 10px;
    border-bottom: 1px solid var(--line);
    background: var(--tab-scrim);
  }
  .tablist {
    display: flex;
    align-items: center;
    gap: 4px;
    overflow-x: auto;
    min-width: 0;
  }
  .new-tab {
    border: none;
    background: transparent;
    color: var(--muted);
    width: 30px;
    height: 30px;
    border-radius: 50%;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
  }
  .new-tab:hover:not(:disabled) {
    background: var(--hover);
    color: var(--text);
  }
  .add-wrap {
    position: relative;
    flex: none;
  }
  .spacer {
    flex: 1;
  }
  .term-toggle {
    flex: none;
    background: transparent;
    border: 1px solid var(--line-strong);
    color: var(--text-body);
    border-radius: var(--radius-pill);
    padding: 5px 12px;
    font-size: 12px;
    font-family: inherit;
  }
  .term-toggle:hover {
    background: var(--hover);
    color: var(--text);
  }
</style>
