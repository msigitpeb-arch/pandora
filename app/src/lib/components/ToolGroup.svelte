<script lang="ts">
  import ActivityStep from '$lib/components/ActivityStep.svelte';
  import type { SessionItem } from '$lib/ipc/types';
  import { formatToolGroupSummary } from '$lib/stores/turnStatusLogic';

  type ToolItem = Extract<SessionItem, { kind: 'tool' }>;

  interface Props {
    tools: ToolItem[];
    running: boolean;
    open: boolean;
    worktreePath?: string | null;
    onToggle: () => void;
  }

  let { tools, running, open, worktreePath = null, onToggle }: Props = $props();

  const summary = $derived(formatToolGroupSummary(tools, running));
</script>

<div class="tool-group">
  <button type="button" class="tool-group-head" aria-expanded={open} onclick={onToggle}>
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
      <polyline points="4 17 10 11 4 5" />
      <line x1="12" x2="20" y1="19" y2="19" />
    </svg>
    <span>{summary.text}</span>
    {#if summary.preview}
      <code class="tool-preview">{summary.preview}</code>
    {/if}
  </button>
  {#if open}
    <div class="tool-group-body">
      {#each tools as t (t.item_id)}
        <ActivityStep item={t} {worktreePath} turnRunning={running} />
      {/each}
    </div>
  {/if}
</div>

<style>
  .tool-group {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .tool-group-head {
    align-self: flex-start;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 28px;
    font-size: 13px;
    color: var(--muted);
  }
  .tool-group-head:hover {
    color: var(--text);
  }
  .tool-preview {
    font-family: var(--font-mono);
    font-size: 12px;
    color: var(--faint);
  }
  .tool-group-body {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding-left: 16px;
    border-left: 1px solid var(--line);
  }
</style>
