<script lang="ts">
  import type { TabRef, TabView } from '$lib/stores/tabLogic';

  interface Props {
    tabs: TabView[];
    showTermToggle: boolean;
    showOrchTerm: boolean;
    canNewTab: boolean;
    onPick: (ref: TabRef) => void;
    onClose: (ref: TabRef) => void;
    onNewTab: () => void;
    onToggleTerm: () => void;
  }

  let {
    tabs,
    showTermToggle,
    showOrchTerm,
    canNewTab,
    onPick,
    onClose,
    onNewTab,
    onToggleTerm
  }: Props = $props();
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
          {tab.label}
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

  <button
    type="button"
    class="new-tab"
    aria-label="Orchestrator baru"
    title="Orchestrator baru"
    disabled={!canNewTab}
    onclick={onNewTab}
  >
    +
  </button>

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
    z-index: 1;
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
    border-radius: var(--radius-pill);
    padding: 0 4px 0 12px;
    height: 30px;
    background: transparent;
    color: var(--muted);
  }
  .tab-pill.active {
    background: var(--hover);
    color: var(--text);
  }
  .tab-label {
    border: none;
    background: transparent;
    color: inherit;
    font-size: 12.5px;
    padding: 0;
    font-family: inherit;
    white-space: nowrap;
  }
  .tab-close {
    border: none;
    background: transparent;
    color: var(--faint);
    font-size: 13px;
    width: 24px;
    height: 24px;
    border-radius: 50%;
  }
  .tab-close:hover {
    color: var(--text);
    background: var(--line);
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
