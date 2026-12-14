<script lang="ts">
  import { ArrowUp } from '@lucide/svelte';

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
    <ArrowUp size={16} strokeWidth={2} aria-hidden="true" />
  </button>
{/if}

<style>
  .send-btn {
    width: 32px;
    height: 32px;
    border-radius: 50%;
    background: var(--hover-accent);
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
