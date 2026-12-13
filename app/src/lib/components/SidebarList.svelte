<script lang="ts">
  import type { SidebarRow } from '$lib/stores/sidebarLogic';

  interface Props {
    rows: SidebarRow[];
    onToggleFold: (orchId: number) => void;
    onOpenRow: (row: SidebarRow) => void;
  }

  let { rows, onToggleFold, onOpenRow }: Props = $props();
</script>

<div class="ws-list">
  {#each rows as row (`${row.kind}-${row.id}`)}
    <div class="ws-item">
      {#if row.kind === 'orch'}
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
            stroke-width="2"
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
        <span class="ws-row-1">
          <span class="ws-title" class:done={row.done}>{row.title}</span>
          {#if row.badgeLabel}
            <span class="badge" class:review={row.badgeVariant === 'review'}>{row.badgeLabel}</span>
          {/if}
          <span class="age">{row.age}</span>
        </span>
        <span class="ws-row-2">
          <span class="dot" style:background={row.dotColor} aria-hidden="true"></span>
          <span>{row.meta}</span>
        </span>
      </button>
    </div>
  {/each}
</div>

<style>
  .ws-list {
    display: flex;
    flex-direction: column;
    gap: 4px;
    overflow-y: auto;
    min-height: 0;
  }
  .ws-item {
    position: relative;
  }
  .chev-btn {
    position: absolute;
    z-index: 1;
    left: 4px;
    top: 8px;
    width: 24px;
    height: 24px;
    border: none;
    border-radius: 7px;
    background: transparent;
    color: var(--muted);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 0;
  }
  .chev-btn svg {
    transition: transform var(--motion-fast);
  }
  .chev-btn svg.shut {
    transform: rotate(-90deg);
  }
  .ws-btn {
    width: 100%;
    text-align: left;
    border: none;
    border-radius: 12px;
    padding: 10px 10px 10px 32px;
    color: var(--text);
    background: transparent;
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-family: inherit;
  }
  .ws-btn.worker {
    padding-left: 44px;
  }
  .ws-btn:hover,
  .ws-btn.active {
    background: var(--hover);
  }
  .ws-row-1 {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
  }
  .ws-title {
    flex: 1;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    font-size: 13.5px;
  }
  .ws-title.done {
    color: var(--faint);
  }
  .badge {
    font-size: 11px;
    border-radius: var(--radius-pill);
    padding: 1px 8px;
    background: var(--amber-bg);
    color: var(--amber);
  }
  .badge.review {
    background: var(--status-review-bg);
    color: var(--status-review);
  }
  .age {
    font-family: var(--font-mono);
    font-size: 11px;
    color: var(--faint);
  }
  .ws-row-2 {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 11.5px;
    color: var(--muted);
    font-family: var(--font-mono);
  }
  .dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    flex: none;
  }
</style>
