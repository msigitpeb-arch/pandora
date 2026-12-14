<script lang="ts">
  interface Props {
    branchPreview: string;
    error: string;
    busy: boolean;
    hasFailed: boolean;
    submitDisabled: boolean;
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
    createMore,
    onToggleCreateMore,
    onClose
  }: Props = $props();
</script>

<details class="advanced">
  <summary>Lanjutan ▾</summary>
  <p class="adv-preview">Branch baru: <span class="meta-mono">{branchPreview}</span></p>
</details>

{#if error}
  <p class="pandora-err" role="alert">{error}</p>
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

  <div class="pandora-modal-actions">
    <button type="button" class="pandora-btn-sec" onclick={onClose}>Batal</button>
    <button type="submit" class="pandora-btn-pri submit-btn" disabled={submitDisabled}>
      <span>{busy ? 'Membuat…' : hasFailed ? 'Coba lagi' : 'Buat'}</span>
      {#if !busy}
        <kbd>Ctrl ↵</kbd>
      {/if}
    </button>
  </div>
</div>

<style>
  .advanced {
    border-top: 1px solid var(--line);
    padding-top: 10px;
    font-size: 13px;
    color: var(--muted);
  }
  .advanced summary {
    cursor: pointer;
    user-select: none;
    list-style: none;
  }
  .adv-preview {
    margin: 8px 0 0;
  }
  .meta-mono {
    font-family: var(--font-mono);
    font-size: 12.5px;
    color: var(--text);
  }
  .footer-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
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
