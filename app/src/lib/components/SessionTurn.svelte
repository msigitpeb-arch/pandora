<script lang="ts">
  import MessageActions from '$lib/components/MessageActions.svelte';
  import PermissionCard from '$lib/components/PermissionCard.svelte';
  import SessionActivity from '$lib/components/SessionActivity.svelte';
  import SessionMarkdown from '$lib/components/SessionMarkdown.svelte';
  import Spinner from '$lib/components/Spinner.svelte';
  import ThreadNotice from '$lib/components/ThreadNotice.svelte';
  import type { SessionState } from '$lib/ipc/types';
  import { formatClockTime } from '$lib/stores/coreLogic';
  import type { SessionTurn } from '$lib/stores/sessionLogic';
  import { resolveTailStatus } from '$lib/stores/turnStatusLogic';

  interface Props {
    turn: SessionTurn;
    startedAtMs?: number;
    worktreePath?: string | null;
    sessionState?: SessionState;
    agentName?: string;
    stopping?: boolean;
    onAnswerPermission: (requestId: string, optionId?: string) => void;
    onReply?: (text: string) => void;
    onRejectAndSend?: (text: string) => void;
  }

  let {
    turn,
    startedAtMs,
    worktreePath = null,
    sessionState,
    agentName = 'Agent',
    stopping = false,
    onAnswerPermission,
    onReply,
    onRejectAndSend
  }: Props = $props();

  let bubbleEl: HTMLDivElement | undefined = $state();

  const answerText = $derived(turn.answer.map((a) => a.text).join('\n\n'));
  const tailLabel = $derived.by(() => {
    const last = turn.activity[turn.activity.length - 1];
    return resolveTailStatus({
      stopping,
      hasThought: last?.kind === 'thought' && !answerText,
      hasAnyAgentEvent:
        turn.activity.length > 0 || Boolean(answerText) || Boolean(turn.pendingPermission),
      hasOutput: Boolean(answerText) || turn.activity.some((a) => a.kind === 'tool'),
      sessionState,
      agentName
    });
  });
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
    <PermissionCard
      item={turn.pendingPermission}
      {agentName}
      onAnswer={onAnswerPermission}
      {onRejectAndSend}
    />
  {/if}

  {#if answerText}
    <article class="agent-msg">
      <SessionMarkdown text={answerText} {worktreePath} streaming={turn.running} />
      {#if !turn.running}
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

  {#if turn.running}
    <div class="stream-wait">
      <Spinner size={16} delayed={true} />
      <span>{tailLabel}</span>
    </div>
  {/if}

  {#each turn.errors as err (err.item_id)}
    <ThreadNotice kind="error" label="Gagal" message={err.message} />
  {/each}

  {#if turn.exited}
    <ThreadNotice
      kind={turn.exited.code && turn.exited.code !== 0 ? 'warning' : 'info'}
      message={turn.exited.code != null
        ? `Agent berhenti (kode ${turn.exited.code}). Kirim pesan untuk menjalankan lagi.`
        : 'Agent berhenti. Kirim pesan untuk menjalankan lagi.'}
    />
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
    max-width: 80%;
    background: var(--bubble-user);
    border: 1px solid var(--line);
    border-radius: 14px;
    padding: 10px 14px;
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
</style>
