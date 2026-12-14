<script lang="ts">
  import MessageActions from '$lib/components/MessageActions.svelte';
  import PermissionCard from '$lib/components/PermissionCard.svelte';
  import SessionActivity from '$lib/components/SessionActivity.svelte';
  import SessionMarkdown from '$lib/components/SessionMarkdown.svelte';
  import type { SessionState } from '$lib/ipc/types';
  import { formatClockTime } from '$lib/stores/coreLogic';
  import type { SessionTurn } from '$lib/stores/sessionLogic';

  interface Props {
    turn: SessionTurn;
    startedAtMs?: number;
    worktreePath?: string | null;
    sessionState?: SessionState;
    agentName?: string;
    onAnswerPermission: (requestId: string, optionId?: string) => void;
    onReply?: (text: string) => void;
  }

  let {
    turn,
    startedAtMs,
    worktreePath = null,
    sessionState,
    agentName = 'Agent',
    onAnswerPermission,
    onReply
  }: Props = $props();

  let bubbleEl: HTMLDivElement | undefined = $state();

  const answerText = $derived(turn.answer.map((a) => a.text).join('\n\n'));
  const clockLabel = $derived(
    startedAtMs != null
      ? formatClockTime(Math.floor((startedAtMs + turn.durationMs) / 1000)).replace(':', '.')
      : '--.--'
  );

  function scrollToUser() {
    bubbleEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
</script>

<section class="turn">
  {#if turn.user}
    <div class="bubble" bind:this={bubbleEl}>{turn.user.text}</div>
  {/if}

  {#if turn.activity.length > 0 || turn.status !== 'completed' || turn.end}
    <SessionActivity
      activity={turn.activity}
      status={turn.status}
      durationMs={turn.durationMs}
      {startedAtMs}
      {sessionState}
      {agentName}
      hasAnswer={Boolean(answerText)}
      {worktreePath}
    />
  {/if}

  {#if turn.pendingPermission}
    <PermissionCard item={turn.pendingPermission} onAnswer={onAnswerPermission} />
  {/if}

  {#if answerText}
    <article class="agent-msg">
      <SessionMarkdown text={answerText} {worktreePath} streaming={turn.running} />
      {#if turn.running}
        <div class="stream-wait">
          <span class="spinner" aria-hidden="true"></span>
          <span>Bekerja…</span>
        </div>
      {:else}
        <MessageActions
          {answerText}
          {clockLabel}
          canScrollUp={Boolean(turn.user)}
          {onReply}
          onScrollUp={scrollToUser}
        />
      {/if}
    </article>
  {/if}

  {#each turn.errors as err (err.item_id)}
    <div class="err-row" role="alert">
      <span class="err-label">Gagal:</span>
      <span>{err.message}</span>
    </div>
  {/each}

  {#if turn.exited}
    <div class="exited-row">
      {turn.exited.code != null
        ? `Agent berhenti (kode ${turn.exited.code}). Kirim pesan untuk menjalankan lagi.`
        : 'Agent berhenti. Kirim pesan untuk menjalankan lagi.'}
    </div>
  {/if}
</section>

<style>
  .turn {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .bubble {
    align-self: flex-end;
    max-width: 70%;
    background: var(--hover);
    border-radius: var(--radius-lg);
    padding: 10px 16px;
    font-size: 14px;
    line-height: 1.55;
    color: var(--text);
    white-space: pre-wrap;
    margin-bottom: 14px;
  }
  .agent-msg {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .stream-wait {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    color: var(--muted);
    margin-top: 4px;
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
  .err-row {
    color: var(--red);
    font-size: 13.5px;
    display: flex;
    gap: 6px;
  }
  .err-label {
    font-weight: 500;
  }
  .exited-row {
    font-family: var(--font-mono);
    font-size: 12px;
    color: var(--muted);
    padding: 8px 12px;
    border: 1px solid var(--line);
    border-radius: var(--radius-sm);
    background: var(--side);
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .spinner {
      animation-duration: 1600ms;
    }
  }
</style>
