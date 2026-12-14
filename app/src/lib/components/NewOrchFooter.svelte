<script lang="ts">
  import { ChevronDown } from '@lucide/svelte';
  import Spinner from '$lib/components/Spinner.svelte';

  interface Props {
    branchPreview: string;
    error: string;
    busy: boolean;
    hasFailed: boolean;
    submitDisabled: boolean;
    disabledReason: string;
    createMore: boolean;
    onToggleCreateMore: () => void;
    onClose: () => void;
  }

  let {
    branchPreview,
    error,
    busy,
    hasFailed,
    submitDisabled,
    disabledReason,
    createMore,
    onToggleCreateMore,
    onClose
  }: Props = $props();

  let advOpen = $state(false);
</script>

<div class="advanced">
  <button
    type="button"
    class="adv-btn"
    aria-expanded={advOpen}
    onclick={() => (advOpen = !advOpen)}
  >
    <span>Lanjutan</span>
    <span class="adv-chev" class:open={advOpen} aria-hidden="true">
      <ChevronDown size={14} strokeWidth={1.75} />
    </span>
  </button>

  <div class="pandora-collapse" class:open={advOpen}>
    <div class="pandora-collapse-inner">
      <p class="adv-preview">Branch baru: <span class="meta-mono">{branchPreview}</span></p>
    </div>
  </div>
</div>

{#if error}
  <p class="err-box" role="alert">{error}</p>
{/if}

<div class="footer-row">
  <button
    type="button"
    role="switch"
    aria-checked={createMore}
    class="more-toggle"
    onclick={onToggleCreateMore}
  >
    <span class="track" class:on={createMore} aria-hidden="true">
      <span class="knob"></span>
    </span>
    <span>Buat lagi</span>
  </button>

  <div class="footer-right">
    {#if submitDisabled && disabledReason && !busy}
      <span class="disabled-reason">{disabledReason}</span>
    {/if}
    <div class="pandora-modal-actions">
      <button type="button" class="pandora-btn-sec" onclick={onClose}>Batal</button>
      <button type="submit" class="pandora-btn-pri submit-btn" disabled={submitDisabled}>
        {#if busy}
          <Spinner size={14} />
          <span>Membuat…</span>
        {:else}
          <span>{hasFailed ? 'Coba lagi' : 'Buat'}</span>
          <kbd>Ctrl ↵</kbd>
        {/if}
      </button>
    </div>
  </div>
</div>

<style>
  .advanced {
    border-top: 1px solid var(--line);
    padding-top: 8px;
  }

  .adv-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 28px;
    padding: 0 8px;
    border-radius: var(--radius-sm);
    font-size: 13px;
    color: var(--muted);
  }

  .adv-btn:hover {
    background: var(--hover);
    color: var(--text);
  }

  .adv-chev {
    display: inline-flex;
    transition: transform var(--dur-fast) var(--ease-standard);
  }

  .adv-chev.open {
    transform: rotate(180deg);
  }

  .adv-preview {
    margin: 8px 0 0 8px;
    font-size: 13px;
    color: var(--muted);
  }

  .meta-mono {
    font-family: var(--font-mono);
    font-size: 12.5px;
    color: var(--text);
  }

  .err-box {
    margin: 0;
    padding: 8px 12px;
    border-radius: var(--radius-md);
    background: color-mix(in srgb, var(--red) 10%, transparent);
    border: 1px solid color-mix(in srgb, var(--red) 30%, transparent);
    color: var(--red);
    font-size: 12.5px;
  }

  .footer-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }

  .footer-right {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .disabled-reason {
    font-size: 12px;
    color: var(--muted);
  }

  .more-toggle {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    color: var(--muted);
  }

  .track {
    width: 28px;
    height: 16px;
    border-radius: 999px;
    background: #444;
    padding: 2px;
    display: inline-flex;
    align-items: center;
    transition: background 150ms;
  }

  .track.on {
    background: var(--accent);
    justify-content: flex-end;
  }

  .knob {
    width: 12px;
    height: 12px;
    border-radius: 50%;
    background: #fff;
  }

  .submit-btn {
    display: inline-flex;
    align-items: center;
    gap: 8px;
  }

  .submit-btn kbd {
    font-family: var(--font-mono);
    font-size: 11px;
    font-weight: 500;
    background: rgba(255, 255, 255, 0.2);
    border-radius: 4px;
    padding: 1px 5px;
  }
</style>
