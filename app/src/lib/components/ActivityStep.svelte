<script lang="ts">
  import { Check, ChevronRight, Circle, X } from '@lucide/svelte';
  import { formatToolTitle, parseToolDetail, type ActivityItem } from '$lib/stores/sessionLogic';
  import { resolveCollapseOpen, toggleCollapseState } from '$lib/stores/turnStatusLogic';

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
  const outputOpen = $derived(resolveCollapseOpen(outputToggled, toolActive));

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
      onclick={() => hasOutput && (outputToggled = toggleCollapseState(outputToggled, toolActive))}
    >
      {#if item.status === 'completed'}
        <Check size={14} strokeWidth={1.75} aria-hidden="true" />
      {:else if item.status === 'failed'}
        <X size={14} strokeWidth={1.75} aria-hidden="true" />
      {:else}
        <Circle size={14} strokeWidth={1.75} aria-hidden="true" />
      {/if}
      <span class="tool-title">{formatToolTitle(item, worktreePath)}</span>
      {#if detail && detail.exitCode !== null}
        <span class="exit-code" class:nonzero={detail.exitCode !== 0}>
          exit {detail.exitCode}
        </span>
      {/if}
      {#if hasOutput}
        <span class="chev" class:open={outputOpen} aria-hidden="true">
          <ChevronRight size={14} strokeWidth={1.75} />
        </span>
      {/if}
    </button>
    {#if hasOutput && detail}
      <div
        class="pandora-collapse"
        class:open={outputOpen}
        data-open={outputOpen}
        inert={!outputOpen}
      >
        <div class="pandora-collapse-inner">
          <pre class="tool-out">{detail.output}</pre>
        </div>
      </div>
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
    display: inline-flex;
    color: var(--faint);
    transition: transform var(--dur-fast) var(--ease-standard);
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
