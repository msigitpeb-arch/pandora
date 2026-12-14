<script lang="ts">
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
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.75"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      {#if copied}
        <path d="M20 6 9 17l-5-5" />
      {:else}
        <rect width="14" height="14" x="8" y="8" rx="2" />
        <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
      {/if}
    </svg>
  </button>
  {#if onReply}
    <button
      type="button"
      class="act-icon"
      aria-label="Balas pesan ini"
      title="Balas"
      onclick={() => onReply?.(answerText)}
    >
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <polyline points="9 14 4 9 9 4" />
        <path d="M20 20v-7a4 4 0 0 0-4-4H4" />
      </svg>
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
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="m18 15-6-6-6 6" />
      </svg>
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
