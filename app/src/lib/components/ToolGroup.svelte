<script lang="ts">
  import { Terminal } from '@lucide/svelte';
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
    <Terminal size={14} strokeWidth={1.75} aria-hidden="true" />
    <span>{summary.text}</span>
    {#if summary.preview}
      <code class="tool-preview">{summary.preview}</code>
    {/if}
  </button>
  <div class="pandora-collapse" class:open data-open={open} inert={!open}>
    <div class="pandora-collapse-inner">
      <div class="tool-group-body">
        {#each tools as t (t.item_id)}
          <ActivityStep item={t} {worktreePath} turnRunning={running} />
        {/each}
      </div>
    </div>
  </div>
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
