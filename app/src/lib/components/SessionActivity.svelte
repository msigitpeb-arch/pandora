<script lang="ts">
  import ActivityStep from '$lib/components/ActivityStep.svelte';
  import ToolGroup from '$lib/components/ToolGroup.svelte';
  import type { SessionItem, SessionState } from '$lib/ipc/types';
  import type { ActivityItem } from '$lib/stores/sessionLogic';
  import { formatTurnStatusLabel, type TurnStatus } from '$lib/stores/turnStatusLogic';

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
  const open = $derived(toggled ?? running);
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
    onclick={() => activity.length > 0 && (toggled = !open)}
  >
    {#if statusDisplay.showSpinner && !statusDisplay.sub}
      <span class="spinner" aria-hidden="true"></span>
    {/if}
    <span>{statusDisplay.primary}</span>
    {#if activity.length > 0}
      <svg
        class="chev"
        class:open
        width="12"
        height="12"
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

  {#if open && grouped.length > 0}
    <div class="act-list">
      {#each grouped as block (block.key)}
        {#if block.kind === 'tools'}
          {@const groupOpen = toolGroupToggled[block.key] ?? running}
          <ToolGroup
            tools={block.tools}
            {running}
            open={groupOpen}
            {worktreePath}
            onToggle={() => (toolGroupToggled = { ...toolGroupToggled, [block.key]: !groupOpen })}
          />
        {:else}
          <ActivityStep item={block.item} {worktreePath} turnRunning={running} />
        {/if}
      {/each}
    </div>
  {/if}

  {#if statusDisplay.showSpinner && statusDisplay.sub && !hasAnswer}
    <div class="sub-wait">
      <span class="spinner" aria-hidden="true"></span>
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
    transition:
      transform 150ms ease,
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
  .spinner {
    width: 14px;
    height: 14px;
    border-radius: 50%;
    border: 1.75px solid var(--line-strong);
    border-top-color: var(--muted);
    animation: spin 800ms linear infinite;
    flex-shrink: 0;
  }
  .sub-wait {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    color: var(--muted);
  }
  .act-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .chev {
      transition: none;
    }
    .spinner {
      animation-duration: 1600ms;
    }
  }
</style>
