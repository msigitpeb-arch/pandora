<script lang="ts">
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
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.75"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
            class:shut={row.folded}
          >
            <path d="m6 9 6 6 6-6"></path>
          </svg>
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
            <span class="spin"></span>
          {:else if row.isMain}
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.75"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"></path>
              <path
                d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"
              ></path>
            </svg>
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
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.75"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <line x1="6" y1="3" x2="6" y2="15"></line>
          <circle cx="18" cy="6" r="3"></circle>
          <circle cx="6" cy="18" r="3"></circle>
          <path d="M18 9a9 9 0 0 1-9 9"></path>
        </svg>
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
  .chev-btn svg {
    transition: transform 150ms;
  }
  .chev-btn svg.shut {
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
  .ws-btn.discovered {
    color: var(--muted);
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
  .spin {
    width: 12px;
    height: 12px;
    border: 2px solid var(--line-strong);
    border-top-color: var(--status-ongoing);
    border-radius: 50%;
    animation: spin 800ms linear infinite;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .spin {
      animation-duration: 1600ms !important;
    }
  }
</style>
