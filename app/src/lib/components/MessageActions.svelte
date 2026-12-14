<script lang="ts">
  import { ArrowUp, Check, Copy, Reply } from '@lucide/svelte';

  interface Props {
    answerText: string;
    clockLabel: string;
    canScrollUp: boolean;
    onReply?: (text: string) => void;
    onScrollUp: () => void;
  }

  let { answerText, clockLabel, canScrollUp, onReply, onScrollUp }: Props = $props();
  let copied = $state(false);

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

<div class="agent-foot">
  <button
    type="button"
    class="act-icon"
    aria-label={copied ? 'Tersalin' : 'Salin jawaban'}
    title={copied ? 'Tersalin' : 'Salin'}
    onclick={copyAnswer}
  >
    {#if copied}
      <Check size={14} strokeWidth={1.75} aria-hidden="true" />
    {:else}
      <Copy size={14} strokeWidth={1.75} aria-hidden="true" />
    {/if}
  </button>
  {#if onReply}
    <button
      type="button"
      class="act-icon"
      aria-label="Balas pesan ini"
      title="Balas"
      onclick={() => onReply?.(answerText)}
    >
      <Reply size={14} strokeWidth={1.75} aria-hidden="true" />
    </button>
  {/if}
  {#if canScrollUp}
    <button
      type="button"
      class="act-icon"
      aria-label="Gulir pesan ini ke atas"
      title="Gulir pesan ini ke atas"
      onclick={onScrollUp}
    >
      <ArrowUp size={14} strokeWidth={1.75} aria-hidden="true" />
    </button>
  {/if}
  {#if copied}
    <span class="copied-tip" role="status">Tersalin</span>
  {/if}
  <span class="clock">{clockLabel}</span>
</div>

<style>
  .agent-foot {
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 24px;
    opacity: 0;
    transition: opacity var(--dur-fast) var(--ease-standard);
  }
  .agent-foot:focus-within {
    opacity: 1;
  }
  :global(.agent-msg:hover) .agent-foot,
  :global(.agent-msg:focus-within) .agent-foot {
    opacity: 1;
  }
  .act-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    border-radius: var(--radius-sm);
    color: var(--faint);
  }
  .act-icon:hover {
    color: var(--text);
    background: var(--hover);
  }
  .copied-tip {
    font-size: 11.5px;
    color: var(--text);
  }
  .clock {
    font-size: 12px;
    color: var(--faint);
    margin-left: 4px;
  }
</style>
