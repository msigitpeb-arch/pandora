<script lang="ts">
  interface Props {
    showStop: boolean;
    disabled: boolean;
    busy: boolean;
    onCancel?: () => void;
  }

  let { showStop, disabled, busy, onCancel }: Props = $props();
</script>

{#if showStop}
  <button
    type="button"
    class="send-btn"
    aria-label="Hentikan"
    title="Hentikan"
    {disabled}
    onclick={() => onCancel?.()}
  >
    <span class="stop-sq" aria-hidden="true"></span>
  </button>
{:else}
  <button
    type="submit"
    class="send-btn"
    aria-label="Kirim"
    title="Kirim"
    disabled={busy || disabled}
  >
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="m5 12 7-7 7 7" /><path d="M12 19V5" />
    </svg>
  </button>
{/if}

<style>
  .send-btn {
    width: 32px;
    height: 32px;
    border-radius: 50%;
    background: #404040;
    color: #ffffff;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }
  .send-btn:hover:not(:disabled) {
    background: #525252;
  }
  .send-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }
  .stop-sq {
    width: 10px;
    height: 10px;
    border-radius: 2px;
    background: #ffffff;
  }
</style>
