<script lang="ts">
  import { Check } from '@lucide/svelte';
  import ActivityStep from '$lib/components/ActivityStep.svelte';
  import ToolIcon from '$lib/components/ToolIcon.svelte';
  import type { SessionItem } from '$lib/ipc/types';
  import { summarizeToolRun } from '$lib/stores/toolLogic';

  type ToolItem = Extract<SessionItem, { kind: 'tool' }>;

  interface Props {
    tools: ToolItem[];
    running: boolean;
    open: boolean;
    worktreePath?: string | null;
    onToggle: () => void;
  }

  let { tools, running, open, worktreePath = null, onToggle }: Props = $props();

  const summary = $derived(summarizeToolRun(tools, running));
</script>

<div class="tool-group">
  <button
    type="button"
    class="tool-group-head"
    class:pulse={summary.active}
    class:done={!summary.active && !summary.failed}
    class:failed={summary.failed}
    aria-expanded={open}
    onclick={onToggle}
  >
    <span class="icon-slot" aria-hidden="true">
      <ToolIcon icon={summary.icon} size={14} />
    </span>
    <span>{summary.text}</span>
    {#if summary.preview}
      <code class="tool-preview">{summary.preview}</code>
    {/if}
    {#if !summary.active && !summary.failed}
      <Check size={12} strokeWidth={1.75} aria-hidden="true" />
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
    transition: color var(--dur-fast) var(--ease-standard);
  }
  .tool-group-head.done {
    color: var(--faint);
  }
  .tool-group-head.failed {
    color: var(--red);
  }
  .tool-group-head.pulse {
    animation: tool-head-pulse 1.5s ease-in-out infinite;
  }
  .tool-group-head:hover,
  .tool-group-head:focus-visible {
    color: var(--text);
  }
  .icon-slot {
    width: 14px;
    height: 14px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }
  @keyframes tool-head-pulse {
    0%,
    100% {
      opacity: 1;
    }
    50% {
      opacity: 0.55;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .tool-group-head.pulse {
      animation: none;
    }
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
