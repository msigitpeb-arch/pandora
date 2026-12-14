<script lang="ts">
  import PermissionCard from '$lib/components/PermissionCard.svelte';
  import SessionActivity from '$lib/components/SessionActivity.svelte';
  import SessionMarkdown from '$lib/components/SessionMarkdown.svelte';
  import { formatClockTime } from '$lib/stores/coreLogic';
  import type { SessionTurn } from '$lib/stores/sessionLogic';

  interface Props {
    turn: SessionTurn;
    startedAtMs?: number;
    worktreePath?: string | null;
    onAnswerPermission: (requestId: string, optionId?: string) => void;
  }

  let { turn, startedAtMs, worktreePath = null, onAnswerPermission }: Props = $props();
  let copied = $state(false);

  const answerText = $derived(turn.answer.map((a) => a.text).join('\n\n'));
  const clockLabel = $derived(
    startedAtMs != null
      ? formatClockTime(Math.floor((startedAtMs + turn.durationMs) / 1000))
      : '--:--'
  );

  async function copyAnswer() {
    if (!answerText) return;
    try {
      await navigator.clipboard.writeText(answerText);
      copied = true;
      setTimeout(() => (copied = false), 1500);
    } catch {
      // Clipboard unavailable in restricted contexts
    }
  }
</script>

<section class="turn">
  {#if turn.user}
    <div class="bubble">{turn.user.text}</div>
  {/if}

  {#if turn.activity.length > 0 || turn.status !== 'completed'}
    <SessionActivity
      activity={turn.activity}
      status={turn.status}
      durationMs={turn.durationMs}
      {startedAtMs}
    />
  {/if}

  {#if turn.pendingPermission}
    <PermissionCard item={turn.pendingPermission} onAnswer={onAnswerPermission} />
  {/if}

  {#if answerText}
    <article class="agent-msg">
      <SessionMarkdown text={answerText} {worktreePath} />
      {#if !turn.running}
        <div class="agent-foot">
          <div class="msg-actions">
            <button type="button" class="act-btn" aria-label="Salin jawaban" onclick={copyAnswer}>
              {copied ? 'Tersalin' : 'Salin'}
            </button>
          </div>
          <span class="clock">{clockLabel}</span>
        </div>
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
    max-width: 560px;
    background: var(--hover);
    border-radius: 18px 18px 6px 18px;
    padding: 10px 14px;
    white-space: pre-wrap;
  }
  .agent-msg {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .agent-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: 32px;
  }
  .msg-actions {
    display: flex;
    gap: 4px;
    opacity: 0;
    transition: opacity var(--motion-fast);
  }
  .agent-msg:hover .msg-actions,
  .agent-msg:focus-within .msg-actions {
    opacity: 1;
  }
  .act-btn {
    height: 32px;
    padding: 0 10px;
    border: 1px solid var(--line-strong);
    border-radius: var(--radius-pill);
    background: var(--bg);
    color: var(--muted);
    font-size: 11.5px;
    font-family: inherit;
  }
  .act-btn:hover {
    color: var(--text);
    background: var(--hover);
  }
  .clock {
    font-family: var(--font-mono);
    font-size: 11px;
    color: var(--faint);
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
</style>
