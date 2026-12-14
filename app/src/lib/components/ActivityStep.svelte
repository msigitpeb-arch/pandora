<script lang="ts">
  import { formatToolTitle, parseToolDetail, type ActivityItem } from '$lib/stores/sessionLogic';

  interface Props {
    item: ActivityItem;
    worktreePath?: string | null;
    turnRunning?: boolean;
  }

  let { item, worktreePath = null, turnRunning = false }: Props = $props();
  let expanded = $state(false);
  let outputToggled = $state<boolean | null>(null);

  const detail = $derived(item.kind === 'tool' ? parseToolDetail(item.detail) : null);
  const hasOutput = $derived(Boolean(detail && detail.output.length > 0));
  const toolActive = $derived(
    item.kind === 'tool' &&
      (turnRunning || item.status === 'in_progress' || item.status === 'pending')
  );
  const outputOpen = $derived(outputToggled ?? toolActive);

  function permLabel(status: string): string {
    if (status === 'allowed') return 'Diizinkan';
    if (status === 'denied') return 'Ditolak';
    return 'Dibatalkan';
  }
</script>

{#if item.kind === 'tool'}
  <div class="tool-block">
    <button
      type="button"
      class="tool-row"
      class:err={item.status === 'failed'}
      disabled={!hasOutput}
      aria-expanded={hasOutput ? outputOpen : undefined}
      onclick={() => hasOutput && (outputToggled = !outputOpen)}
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
      >
        {#if item.status === 'completed'}
          <path d="M20 6 9 17l-5-5" />
        {:else if item.status === 'failed'}
          <path d="M18 6 6 18M6 6l12 12" />
        {:else}
          <circle cx="12" cy="12" r="9" />
        {/if}
      </svg>
      <span class="tool-title">{formatToolTitle(item, worktreePath)}</span>
      {#if detail && detail.exitCode !== null}
        <span class="exit-code" class:nonzero={detail.exitCode !== 0}>
          exit {detail.exitCode}
        </span>
      {/if}
      {#if hasOutput}
        <svg
          class="chev"
          class:open={outputOpen}
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.75"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="m9 6 6 6-6 6" />
        </svg>
      {/if}
    </button>
    {#if hasOutput && outputOpen && detail}
      <pre class="tool-out">{detail.output}</pre>
    {/if}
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
  .tool-block {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .tool-row {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    text-align: left;
    min-height: 28px;
    font-size: 13px;
    color: var(--muted);
  }
  .tool-row:disabled {
    cursor: default;
  }
  .tool-row.err {
    color: var(--red);
  }
  .tool-title {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-body);
  }
  .exit-code {
    flex-shrink: 0;
    font-family: var(--font-mono);
    font-size: 12px;
    color: var(--faint);
  }
  .exit-code.nonzero {
    color: var(--red);
  }
  .chev {
    flex-shrink: 0;
    color: var(--faint);
    transition: transform 150ms ease;
  }
  .chev.open {
    transform: rotate(90deg);
  }
  .tool-out {
    margin: 0;
    padding: 8px 12px;
    background: var(--raised);
    border-radius: 8px;
    font-family: var(--font-mono);
    font-size: 12.5px;
    line-height: 1.5;
    color: var(--text-body);
    max-height: 240px;
    overflow: auto;
    white-space: pre-wrap;
    word-break: break-word;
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
  @media (prefers-reduced-motion: reduce) {
    .chev {
      transition: none;
    }
  }
</style>
