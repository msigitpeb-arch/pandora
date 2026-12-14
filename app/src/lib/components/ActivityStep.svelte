<script lang="ts">
  import type { ToolStatus } from '$lib/ipc/types';
  import type { ActivityItem } from '$lib/stores/sessionLogic';

  interface Props {
    item: ActivityItem;
  }

  let { item }: Props = $props();
  let expanded = $state(false);

  function toolLabel(status: ToolStatus): string {
    if (status === 'completed') return 'selesai';
    if (status === 'failed') return 'gagal';
    if (status === 'in_progress') return 'berjalan';
    return 'menunggu';
  }

  function permLabel(status: string): string {
    if (status === 'allowed') return 'Diizinkan';
    if (status === 'denied') return 'Ditolak';
    return 'Dibatalkan';
  }
</script>

{#if item.kind === 'tool'}
  <div class="tool-row" class:err={item.status === 'failed'}>
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.7"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      {#if item.status === 'completed'}
        <path d="M20 6 9 17l-5-5" />
      {:else if item.status === 'failed'}
        <path d="M18 6 6 18M6 6l12 12" />
      {:else}
        <circle cx="12" cy="12" r="9" />
      {/if}
    </svg>
    <span class="tool-title">{item.title}</span>
    <span class="tool-status">{toolLabel(item.status)}</span>
  </div>
{:else if item.kind === 'thought'}
  <div class="thought-row">
    <p class="thought-text" class:clamped={!expanded}>{item.text}</p>
    {#if item.text.length > 140}
      <button type="button" class="more-btn" onclick={() => (expanded = !expanded)}>
        {expanded ? 'ringkas' : 'lihat semua'}
      </button>
    {/if}
  </div>
{:else if item.kind === 'plan'}
  <ul class="plan-list">
    {#each item.entries as entry, i (i)}
      <li class:done={entry.status === 'completed'}>
        <span>{entry.status === 'completed' ? '[x]' : '[ ]'}</span>
        <span>{entry.content}</span>
      </li>
    {/each}
  </ul>
{:else if item.kind === 'permission'}
  <div class="perm-done">
    <span>{permLabel(item.status)}:</span>
    <span class="mono">{item.title}</span>
  </div>
{/if}

<style>
  .tool-row {
    display: flex;
    align-items: center;
    gap: 8px;
    font-family: var(--font-mono);
    font-size: 12px;
    color: var(--muted);
  }
  .tool-row.err {
    color: var(--red);
  }
  .tool-title {
    color: var(--text-body);
  }
  .tool-status {
    color: var(--faint);
    font-size: 11px;
  }
  .thought-text {
    margin: 0;
    color: var(--muted);
    font-size: 13px;
    white-space: pre-wrap;
  }
  .thought-text.clamped {
    display: -webkit-box;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .more-btn {
    font-size: 11.5px;
    color: var(--faint);
    margin-top: 2px;
  }
  .more-btn:hover {
    color: var(--text);
  }
  .plan-list {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-family: var(--font-mono);
    font-size: 12px;
    color: var(--muted);
  }
  .plan-list li {
    display: flex;
    gap: 6px;
  }
  .plan-list li.done {
    color: var(--faint);
  }
  .perm-done {
    display: flex;
    gap: 6px;
    font-size: 12px;
    color: var(--muted);
  }
  .mono {
    font-family: var(--font-mono);
  }
</style>
