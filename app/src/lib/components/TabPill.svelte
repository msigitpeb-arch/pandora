<script lang="ts">
  import { X } from '@lucide/svelte';
  import AgentIcon from '$lib/components/AgentIcon.svelte';
  import Spinner from '$lib/components/Spinner.svelte';
  import type { TabRef, TabView } from '$lib/stores/tabLogic';

  interface Props {
    tab: TabView;
    onPick: (ref: TabRef) => void;
    onClose: (ref: TabRef) => void;
  }

  let { tab, onPick, onClose }: Props = $props();
</script>

<span class="tab-pill" class:active={tab.active}>
  <button
    type="button"
    role="tab"
    aria-selected={tab.active}
    class="tab-label"
    onclick={() => onPick({ kind: tab.kind, id: tab.id })}
  >
    {#if tab.working}
      <Spinner size={12} color="var(--status-ongoing)" />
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
    <X size={12} strokeWidth={1.75} aria-hidden="true" />
  </button>
</span>

<style>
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
  .tab-close {
    border: none;
    background: transparent;
    color: var(--faint);
    width: 22px;
    height: 22px;
    border-radius: var(--radius-sm);
    display: inline-flex;
    align-items: center;
    justify-content: center;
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
  @media (prefers-reduced-motion: reduce) {
    .tab-close {
      transition: none;
    }
  }
</style>
