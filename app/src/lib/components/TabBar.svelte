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
    onReorder?: (fromIndex: number, toIndex: number) => void;
    onNewOrchForAgent: (agentId: string, openIn: 'chat' | 'terminal') => void;
    onNewShell: () => void;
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
    onReorder,
    onNewOrchForAgent,
    onNewShell,
    onOpenAgents,
    onToggleTerm
  }: Props = $props();

  let menuOpen = $state(false);
  let addWrap: HTMLDivElement | undefined = $state();
  let addBtn: HTMLButtonElement | undefined = $state();
  let listEl: HTMLDivElement | undefined = $state();
  let dragIndex = $state<number | null>(null);
  let dragStartX = 0;
  let didDrag = $state(false);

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

  function handleTabPointerDown(index: number, e: PointerEvent) {
    if (e.button !== 0 || !onReorder) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('.tab-close')) return;
    dragIndex = index;
    dragStartX = e.clientX;
    didDrag = false;

    const onMove = (ev: PointerEvent) => {
      if (dragIndex == null || !listEl) return;
      if (!didDrag && Math.abs(ev.clientX - dragStartX) < 5) return;
      didDrag = true;
      const pills = [...listEl.querySelectorAll<HTMLElement>('.tab-pill')];
      for (let i = 0; i < pills.length; i++) {
        const rect = pills[i].getBoundingClientRect();
        if (ev.clientX >= rect.left && ev.clientX <= rect.right && i !== dragIndex) {
          onReorder(dragIndex, i);
          dragIndex = i;
          break;
        }
      }
    };

    const onUp = () => {
      dragIndex = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }
</script>

<div class="tabbar" role="region" aria-label="Bar tab">
  <div class="tablist" role="tablist" aria-label="Tab terbuka" bind:this={listEl}>
    {#each tabs as tab, idx (tab.key)}
      <TabPill
        {tab}
        index={idx}
        dragging={didDrag && dragIndex === idx}
        onPick={(ref) => {
          if (!didDrag) onPick(ref);
          didDrag = false;
        }}
        {onClose}
        onPointerDownTab={handleTabPointerDown}
      />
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
      {tabs}
      {agents}
      onClose={() => closeMenu(true)}
      {onPick}
      {onNewOrchForAgent}
      {onNewShell}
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
    width: 26px;
    height: 26px;
    border-radius: var(--radius-md);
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
    padding: 4px 10px;
    font-size: 12px;
    font-family: inherit;
  }
  .term-toggle:hover {
    background: var(--hover);
    color: var(--text);
  }
</style>
