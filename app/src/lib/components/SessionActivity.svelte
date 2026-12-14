<script lang="ts">
  import { ChevronRight } from '@lucide/svelte';
  import ActivityStep from '$lib/components/ActivityStep.svelte';
  import Spinner from '$lib/components/Spinner.svelte';
  import ToolGroup from '$lib/components/ToolGroup.svelte';
  import type { SessionItem, SessionState } from '$lib/ipc/types';
  import type { ActivityItem } from '$lib/stores/sessionLogic';
  import {
    formatTurnStatusLabel,
    resolveCollapseOpen,
    toggleCollapseState,
    type TurnStatus
  } from '$lib/stores/turnStatusLogic';

  interface Props {
    activity: ActivityItem[];
    status: TurnStatus;
    durationMs: number;
    startedAtMs?: number;
    sessionState?: SessionState;
    agentName?: string;
    hasAnswer?: boolean;
    worktreePath?: string | null;
  }

  type ToolItem = Extract<SessionItem, { kind: 'tool' }>;
  type GroupedBlock =
    | { kind: 'tools'; key: string; tools: ToolItem[] }
    | { kind: 'other'; key: string; item: ActivityItem };

  let {
    activity,
    status,
    durationMs,
    startedAtMs,
    sessionState,
    agentName = 'Agent',
    hasAnswer = false,
    worktreePath = null
  }: Props = $props();

  let toggled = $state<boolean | null>(null);
  let toolGroupToggled = $state<Record<string, boolean>>({});
  let nowMs = $state(Date.now());

  const running = $derived(status === 'running');
  const open = $derived(resolveCollapseOpen(toggled, running));
  const liveDurationMs = $derived(
    running && startedAtMs != null ? Math.max(0, nowMs - startedAtMs) : durationMs
  );
  const statusDisplay = $derived(
    formatTurnStatusLabel(status, liveDurationMs, sessionState, agentName, hasAnswer)
  );

  const grouped = $derived.by<GroupedBlock[]>(() => {
    const out: GroupedBlock[] = [];
    for (const item of activity) {
      if (item.kind === 'tool') {
        const last = out[out.length - 1];
        if (last && last.kind === 'tools') {
          last.tools.push(item);
        } else {
          out.push({ kind: 'tools', key: item.item_id, tools: [item] });
        }
      } else {
        out.push({ kind: 'other', key: item.item_id, item });
      }
    }
    return out;
  });

  $effect(() => {
    if (!running || startedAtMs == null) return;
    nowMs = Date.now();
    const id = setInterval(() => {
      nowMs = Date.now();
    }, 1000);
    return () => clearInterval(id);
  });
</script>

<div class="act-wrap">
  <button
    type="button"
    class="act-toggle"
    class:failed={status === 'failed'}
    class:completed={status === 'completed'}
    aria-expanded={activity.length > 0 ? open : undefined}
    onclick={() => activity.length > 0 && (toggled = toggleCollapseState(toggled, running))}
  >
    {#if statusDisplay.showSpinner && !statusDisplay.sub}
      <Spinner size={14} />
    {/if}
    <span>{statusDisplay.primary}</span>
    {#if activity.length > 0}
      <span class="chev" class:open aria-hidden="true">
        <ChevronRight size={14} strokeWidth={1.75} />
      </span>
    {/if}
  </button>

  {#if grouped.length > 0}
    <div class="pandora-collapse" class:open data-open={open} inert={!open}>
      <div class="pandora-collapse-inner">
        <div class="act-list">
          {#each grouped as block (block.key)}
            {#if block.kind === 'tools'}
              {@const groupOpen = toolGroupToggled[block.key] ?? running}
              <ToolGroup
                tools={block.tools}
                {running}
                open={groupOpen}
                {worktreePath}
                onToggle={() =>
                  (toolGroupToggled = { ...toolGroupToggled, [block.key]: !groupOpen })}
              />
            {:else}
              <ActivityStep item={block.item} {worktreePath} turnRunning={running} />
            {/if}
          {/each}
        </div>
      </div>
    </div>
  {/if}

  {#if statusDisplay.showSpinner && statusDisplay.sub && !hasAnswer}
    <div class="sub-wait">
      <Spinner size={14} />
      <span>{statusDisplay.sub}</span>
    </div>
  {/if}
</div>

<style>
  .act-wrap {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .act-toggle {
    align-self: flex-start;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 28px;
    font-size: 13px;
    color: var(--muted);
  }
  .act-toggle:hover {
    color: var(--text);
  }
  .act-toggle.failed {
    color: var(--red);
  }
  .chev {
    flex-shrink: 0;
    display: inline-flex;
    transition:
      transform var(--dur-fast) var(--ease-standard),
      opacity 100ms ease;
  }
  .act-toggle.completed .chev {
    opacity: 0;
  }
  .act-toggle.completed:hover .chev,
  .act-toggle.completed:focus-visible .chev,
  .act-toggle.completed .chev.open {
    opacity: 1;
  }
  .chev.open {
    transform: rotate(90deg);
  }
  .act-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  @media (prefers-reduced-motion: reduce) {
    .chev {
      transition: none;
    }
  }
</style>
