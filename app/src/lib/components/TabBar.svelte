<script lang="ts">
  import AgentIcon from '$lib/components/AgentIcon.svelte';
  import TabAddMenu from '$lib/components/TabAddMenu.svelte';
  import type { TabRef, TabView } from '$lib/stores/tabLogic';

  interface Props {
    tabs: TabView[];
    showTermToggle: boolean;
    showOrchTerm: boolean;
    canNewTab: boolean;
    hasActiveOrch: boolean;
    onPick: (ref: TabRef) => void;
    onClose: (ref: TabRef) => void;
    onNewTab: () => void;
    onNewShell: () => void;
    onOpenDiff: () => void;
    onToggleTerm: () => void;
  }

  let {
    tabs,
    showTermToggle,
    showOrchTerm,
    canNewTab,
    hasActiveOrch,
    onPick,
    onClose,
    onNewTab,
    onNewShell,
    onOpenDiff,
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
      <span class="tab-pill" class:active={tab.active}>
        <button
          type="button"
          role="tab"
          aria-selected={tab.active}
          class="tab-label"
          onclick={() => onPick({ kind: tab.kind, id: tab.id })}
        >
          {#if tab.working}
            <span class="tab-spin" aria-hidden="true"></span>
          {:else if tab.agent}
            <AgentIcon agent={tab.agent} size={14} />
          {/if}
          <span class="tab-text">{tab.label}</span>
        </button>
        <button
          type="button"
          class="tab-close"
          aria-label="Tutup tab {tab.label}"
          onclick={() => onClose({ kind: tab.kind, id: tab.id })}
        >
          ×
        </button>
      </span>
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
      +
    </button>
    <TabAddMenu
      open={menuOpen}
      {hasActiveOrch}
      onClose={() => closeMenu(true)}
      onNewWorkspace={onNewTab}
      {onNewShell}
      {onOpenDiff}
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
  .tab-pill {
    flex: none;
    display: flex;
    align-items: center;
    gap: 4px;
    border-radius: var(--radius-sm);
    padding: 0 4px 0 10px;
    height: 28px;
    background: transparent;
    color: var(--muted);
  }
  .tab-pill:hover {
    background: var(--hover);
  }
  .tab-pill.active {
    background: var(--hover);
    color: var(--text);
  }
  .tab-label {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    border: none;
    background: transparent;
    color: inherit;
    font-size: 12.5px;
    padding: 0;
    font-family: inherit;
    white-space: nowrap;
  }
  .tab-text {
    max-width: 200px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .tab-spin {
    width: 12px;
    height: 12px;
    border-radius: 50%;
    border: 1.5px solid var(--line-strong);
    border-top-color: var(--status-ongoing);
    animation: tab-spin 800ms linear infinite;
    flex-shrink: 0;
  }
  .tab-close {
    border: none;
    background: transparent;
    color: var(--faint);
    font-size: 13px;
    width: 22px;
    height: 22px;
    border-radius: var(--radius-sm);
    opacity: 0;
    transition: opacity 100ms ease;
  }
  .tab-pill:hover .tab-close,
  .tab-pill:focus-within .tab-close,
  .tab-pill.active .tab-close {
    opacity: 1;
  }
  .tab-close:hover {
    color: var(--text);
    background: var(--line);
  }
  @keyframes tab-spin {
    to {
      transform: rotate(360deg);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .tab-spin {
      animation-duration: 1600ms;
    }
    .tab-close {
      transition: none;
    }
  }
  .new-tab {
    border: none;
    background: transparent;
    color: var(--muted);
    font-size: 16px;
    width: 30px;
    height: 30px;
    border-radius: 50%;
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
