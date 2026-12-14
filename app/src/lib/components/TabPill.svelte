<script lang="ts">
  import { SquareTerminal, X } from '@lucide/svelte';
  import AgentIcon from '$lib/components/AgentIcon.svelte';
  import type { TabRef, TabView } from '$lib/stores/tabLogic';

  interface Props {
    tab: TabView;
    index: number;
    dragging?: boolean;
    onPick: (ref: TabRef) => void;
    onClose: (ref: TabRef) => void;
    onPointerDownTab?: (index: number, e: PointerEvent) => void;
  }

  let { tab, index, dragging = false, onPick, onClose, onPointerDownTab }: Props = $props();
</script>

<span
  class="tab-pill"
  class:active={tab.active}
  class:dragging
  role="presentation"
  data-tab-index={index}
  onpointerdown={(e) => onPointerDownTab?.(index, e)}
>
  <button
    type="button"
    role="tab"
    aria-selected={tab.active}
    class="tab-label"
    onclick={() => onPick({ kind: tab.kind, id: tab.id })}
  >
    <span class="tab-icon" class:inactive={!tab.active} aria-hidden="true">
      {#if tab.asking}
        <span class="status-dot asking"></span>
      {:else if tab.working}
        <span class="status-dot working"></span>
      {:else if tab.kind === 'shell'}
        <SquareTerminal size={12} strokeWidth={1.75} />
      {:else if tab.agent}
        <AgentIcon agent={tab.agent} size={12} />
      {:else}
        <SquareTerminal size={12} strokeWidth={1.75} />
      {/if}
    </span>
    <span class="tab-text">{tab.label}</span>
  </button>
  <button
    type="button"
    class="tab-close"
    aria-label="Tutup tab {tab.label}"
    onclick={(e) => {
      e.stopPropagation();
      onClose({ kind: tab.kind, id: tab.id });
    }}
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
    min-width: 88px;
    max-width: 220px;
    height: var(--tab-pill-h);
    border-radius: var(--radius-md);
    padding: 0 8px;
    background: transparent;
    color: var(--muted);
    user-select: none;
    touch-action: none;
  }
  .tab-pill:hover {
    background: color-mix(in srgb, var(--text) 5%, transparent);
  }
  .tab-pill.active {
    background: var(--hover-accent);
    color: var(--text);
  }
  .tab-pill.dragging {
    opacity: 0.65;
  }
  .tab-label {
    flex: 1;
    min-width: 0;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    border: none;
    background: transparent;
    color: inherit;
    font-size: 12px;
    padding: 0;
    font-family: inherit;
    white-space: nowrap;
  }
  .tab-icon {
    width: 12px;
    height: 12px;
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }
  .tab-icon.inactive {
    opacity: 0.7;
  }
  .status-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
  }
  .status-dot.working {
    background: var(--status-ongoing);
  }
  .status-dot.asking {
    background: var(--status-asking);
  }
  .tab-text {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    text-align: left;
  }
  .tab-close {
    flex: none;
    border: none;
    background: transparent;
    color: var(--faint);
    width: 18px;
    height: 18px;
    border-radius: var(--radius-sm);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    opacity: 0;
    transition: opacity 100ms ease;
  }
  .tab-pill:hover .tab-close,
  .tab-pill:focus-within .tab-close {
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
