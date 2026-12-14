<script lang="ts">
  import ActivityStep from '$lib/components/ActivityStep.svelte';
  import {
    formatActivitySummary,
    type ActivityItem,
    type TurnStatus
  } from '$lib/stores/sessionLogic';

  interface Props {
    activity: ActivityItem[];
    status: TurnStatus;
    durationMs: number;
    startedAtMs?: number;
  }

  let { activity, status, durationMs, startedAtMs }: Props = $props();
  let toggled = $state<boolean | null>(null);
  let nowMs = $state(Date.now());

  const running = $derived(status === 'running');
  const open = $derived(toggled ?? running);
  const liveDurationMs = $derived(
    running && startedAtMs != null ? Math.max(0, nowMs - startedAtMs) : durationMs
  );
  const summary = $derived(formatActivitySummary(status, liveDurationMs));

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
    aria-expanded={open}
    onclick={() => (toggled = !open)}
  >
    {#if running}
      <span class="live-dot" aria-hidden="true"></span>
    {/if}
    <span>{summary}</span>
    {#if activity.length > 0}
      <svg
        class="chev"
        class:open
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
        <path d="m9 6 6 6-6 6" />
      </svg>
    {/if}
  </button>

  {#if open && activity.length > 0}
    <div class="act-list">
      {#each activity as item (item.item_id)}
        <ActivityStep {item} />
      {/each}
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
    font-family: var(--font-mono);
    font-size: 12px;
    color: var(--faint);
  }
  .act-toggle:hover {
    color: var(--text);
  }
  .act-toggle.failed {
    color: var(--red);
  }
  .chev {
    flex-shrink: 0;
    transition: transform 150ms ease;
  }
  .chev.open {
    transform: rotate(90deg);
  }
  .live-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--status-ongoing);
    animation: pulse 1.4s ease-in-out infinite;
  }
  @keyframes pulse {
    0%,
    100% {
      opacity: 0.35;
    }
    50% {
      opacity: 1;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .chev {
      transition: none;
    }
    .live-dot {
      animation: none;
      opacity: 1;
    }
  }
  .act-list {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding-left: 10px;
    border-left: 1px solid var(--line);
  }
</style>
