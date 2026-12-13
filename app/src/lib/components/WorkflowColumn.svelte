<script lang="ts">
  import type { WorkflowCard, WorkflowColumnData } from '$lib/stores/workflowLogic';

  let {
    column,
    busyTaskId,
    onOpen,
    onAction
  }: {
    column: WorkflowColumnData;
    busyTaskId: number | null;
    onOpen: (card: WorkflowCard) => void;
    onAction: (taskId: number, action: 'start' | 'approve' | 'revise' | 'retry') => void;
  } = $props();
</script>

<section class="col" aria-label={column.title}>
  <header class="col-head">
    <span class="dot" style="background: {column.color}"></span>
    <span class="title">{column.title}</span>
    <span class="count">{column.cards.length}</span>
  </header>

  <div class="cards">
    {#if column.cards.length === 0}
      <p class="empty">Kosong</p>
    {:else}
      {#each column.cards as card (card.id)}
        <article class="card">
          <div class="top">
            <span class="id">
              <span class="dot" style="background: {card.dotColor}"></span>
              {card.taskLabel}
            </span>
            <span class="orch">{card.orchLabel}</span>
          </div>
          <p class="name">{card.title}</p>
          <p class="out">{card.lastLine}</p>
          {#if card.needsYou}
            <span class="badge amber">Needs you</span>
          {:else if card.failed}
            <span class="badge red">Gagal</span>
          {/if}
          <div class="actions">
            <button type="button" onclick={() => onOpen(card)}>Buka</button>
            {#if card.status === 'ready'}
              <button
                type="button"
                disabled={busyTaskId === card.id}
                onclick={() => onAction(card.id, 'start')}
              >
                Mulai
              </button>
            {:else if card.status === 'review'}
              <button
                type="button"
                disabled={busyTaskId === card.id}
                onclick={() => onAction(card.id, 'approve')}
              >
                Setujui
              </button>
              <button
                type="button"
                disabled={busyTaskId === card.id}
                onclick={() => onAction(card.id, 'revise')}
              >
                Revisi
              </button>
            {:else if card.status === 'failed'}
              <button
                type="button"
                disabled={busyTaskId === card.id}
                onclick={() => onAction(card.id, 'retry')}
              >
                Ulangi
              </button>
            {/if}
          </div>
        </article>
      {/each}
    {/if}
  </div>
</section>

<style>
  .col {
    background: var(--side);
    border: 1px solid var(--line);
    border-radius: 16px;
    display: flex;
    flex-direction: column;
    min-height: 560px;
  }

  .col-head {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 14px 16px;
    border-bottom: 1px solid var(--line);
  }

  .dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    flex-shrink: 0;
  }

  .title {
    font-size: 14px;
    font-weight: 500;
  }

  .count {
    margin-left: auto;
    color: var(--faint);
    font-family: var(--font-mono);
    font-size: 12px;
  }

  .cards {
    padding: 12px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .empty {
    margin: 8px 4px;
    color: var(--faint);
    font-size: 12.5px;
  }

  .card {
    background: var(--raised);
    border: 1px solid var(--line);
    border-radius: 14px;
    padding: 12px;
  }

  .top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .id {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    color: var(--faint);
    font-family: var(--font-mono);
    font-size: 11px;
  }

  .orch {
    padding: 1px 6px;
    border-radius: 6px;
    border: 1px solid var(--line);
    color: var(--faint);
    font-family: var(--font-mono);
    font-size: 11px;
  }

  .name {
    margin: 7px 0 0;
    font-size: 14px;
    font-weight: 500;
  }

  .out {
    margin: 6px 0 0;
    color: var(--faint);
    font-family: var(--font-mono);
    font-size: 11.5px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .badge {
    display: inline-block;
    margin-top: 8px;
    padding: 3px 8px;
    border-radius: 999px;
    font-size: 11px;
  }

  .badge.amber {
    background: var(--amber-bg);
    color: var(--amber);
    border: 1px solid var(--amber-line);
  }

  .badge.red {
    background: rgba(232, 168, 152, 0.14);
    color: var(--red);
  }

  .actions {
    margin-top: 10px;
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .actions button {
    height: 26px;
    padding: 0 10px;
    border-radius: 7px;
    border: 1px solid var(--line);
    color: var(--muted);
    font-size: 12px;
  }

  .actions button:hover:not(:disabled) {
    color: var(--text);
    background: var(--hover);
  }

  .actions button:disabled {
    opacity: 0.5;
    cursor: default;
  }
</style>
