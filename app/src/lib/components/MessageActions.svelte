<script lang="ts">
  import { Check, ChevronUp, Copy, Reply } from '@lucide/svelte';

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
      <Check size={16} strokeWidth={1.75} aria-hidden="true" />
    {:else}
      <Copy size={16} strokeWidth={1.75} aria-hidden="true" />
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
      <Reply size={16} strokeWidth={1.75} aria-hidden="true" />
    </button>
  {/if}
  {#if canScrollUp}
    <button
      type="button"
      class="act-icon"
      aria-label="Naik ke pesan user"
      title="Naik"
      onclick={onScrollUp}
    >
      <ChevronUp size={16} strokeWidth={1.75} aria-hidden="true" />
    </button>
  {/if}
  <span class="clock">{clockLabel}</span>
</div>

<style>
  .agent-foot {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 28px;
  }
  .act-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 28px;
    min-height: 28px;
    border-radius: var(--radius-sm);
    color: var(--faint);
  }
  .act-icon:hover {
    color: var(--text);
    background: var(--hover);
  }
  .clock {
    font-size: 13px;
    color: var(--faint);
  }
</style>
