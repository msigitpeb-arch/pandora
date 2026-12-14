<script lang="ts">
  import { ChevronDown, GitBranch, Home } from '@lucide/svelte';
  import Spinner from '$lib/components/Spinner.svelte';
  import type { DiscoveredWorktree } from '$lib/ipc/types';
  import type { SidebarRow } from '$lib/stores/sidebarLogic';

  interface Props {
    rows: SidebarRow[];
    discoveredItems: DiscoveredWorktree[];
    onToggleFold: (orchId: number) => void;
    onOpenRow: (row: SidebarRow) => void;
    onOpenDiscovered: (wt: DiscoveredWorktree) => void;
  }

  let { rows, discoveredItems, onToggleFold, onOpenRow, onOpenDiscovered }: Props = $props();
</script>

<div class="ws-list">
  {#each rows as row (`${row.kind}-${row.id}`)}
    <div class="ws-item">
      {#if row.kind === 'orch' && row.childCount > 0}
        <button
          type="button"
          class="chev-btn"
          aria-label="{row.folded ? 'Buka' : 'Tutup'} terminal {row.shortCode}"
          aria-expanded={!row.folded}
          title="{row.folded ? 'Buka' : 'Tutup'} terminal {row.shortCode}"
          onclick={() => onToggleFold(row.id)}
        >
          <span class="chev" class:shut={row.folded} aria-hidden="true">
            <ChevronDown size={14} strokeWidth={1.75} />
          </span>
        </button>
      {/if}

      <button
        type="button"
        class="ws-btn"
        class:active={row.active}
        class:worker={row.kind === 'worker'}
        onclick={() => onOpenRow(row)}
      >
        <span class="ws-leading" aria-hidden="true">
          {#if row.working}
            <Spinner size={12} color="var(--status-ongoing)" />
          {:else if row.isMain}
            <Home size={14} strokeWidth={1.75} />
          {:else if row.kind === 'worker'}
            <span class="dot" style:background={row.dotColor}></span>
          {/if}
        </span>

        <span class="ws-title" class:done={row.done}>{row.title}</span>

        {#if row.badgeLabel}
          <span class="badge" class:review={row.badgeVariant === 'review'}>{row.badgeLabel}</span>
        {/if}

        <span class="age">{row.age}</span>
      </button>
    </div>
  {/each}

  {#each discoveredItems as wt (wt.path)}
    <button
      type="button"
      class="ws-btn discovered"
      title={wt.path}
      onclick={() => onOpenDiscovered(wt)}
    >
      <span class="ws-leading" aria-hidden="true">
        <GitBranch size={14} strokeWidth={1.75} />
      </span>
      <span class="ws-title">{wt.branch}</span>
    </button>
  {/each}
</div>

<style>
  .ws-list {
    display: flex;
    flex-direction: column;
    gap: 2px;
    overflow-y: auto;
    min-height: 0;
  }
  .ws-item {
    position: relative;
    animation: pandora-ws-row-in var(--dur-row) var(--ease-out-expo);
  }

  .ws-btn.discovered {
    color: var(--muted);
    animation: pandora-ws-row-in var(--dur-row) var(--ease-out-expo);
  }

  @keyframes pandora-ws-row-in {
    from {
      opacity: 0;
      transform: translateY(-2px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .ws-item,
    .ws-btn.discovered {
      animation: none;
    }
  }
  .chev-btn {
    position: absolute;
    z-index: 1;
    left: 2px;
    top: 6px;
    width: 24px;
    height: 24px;
    border-radius: 6px;
    color: var(--muted);
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .chev {
    display: inline-flex;
    transition: transform var(--dur-fast) var(--ease-standard);
  }
  .chev.shut {
    transform: rotate(-90deg);
  }
  .ws-btn {
    width: 100%;
    height: 36px;
    padding: 0 10px 0 26px;
    border-radius: 8px;
    color: var(--text);
    display: flex;
    align-items: center;
    gap: 8px;
    text-align: left;
    transition: background 100ms;
  }
  .ws-btn.worker {
    padding-left: 40px;
  }
  .ws-btn:hover,
  .ws-btn.active {
    background: var(--hover);
    color: var(--text);
  }
  .ws-leading {
    width: 14px;
    height: 14px;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--muted);
    flex: none;
  }
  .ws-title {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    font-size: 14px;
  }
  .ws-title.done {
    color: var(--faint);
  }
  .badge {
    font-size: 11px;
    border-radius: var(--radius-pill);
    padding: 1px 7px;
    background: var(--amber-bg);
    color: var(--amber);
    flex: none;
  }
  .badge.review {
    background: var(--status-review-bg);
    color: var(--status-review);
  }
  .age {
    font-size: 12px;
    color: var(--faint);
    flex: none;
  }
  .dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
  }
</style>
