<script lang="ts">
  interface Props {
    branchPreview: string;
    error: string;
    busy: boolean;
    hasFailed: boolean;
    submitDisabled: boolean;
    onClose: () => void;
  }

  let { branchPreview, error, busy, hasFailed, submitDisabled, onClose }: Props = $props();
</script>

<details class="advanced">
  <summary>Advanced</summary>
  <p class="adv-preview">Branch baru: <span class="meta-mono">{branchPreview}</span></p>
</details>
{#if error}<p class="pandora-err" role="alert">{error}</p>{/if}
<div class="pandora-modal-actions">
  <button type="button" class="pandora-btn-sec" onclick={onClose}>Batal</button>
  <button type="submit" class="pandora-btn-pri" disabled={submitDisabled}>
    {busy ? 'Membuat…' : hasFailed ? 'Coba lagi' : 'Buat workspace'}
  </button>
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
  }
  .advanced summary:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
    box-shadow: var(--focus-ring);
    border-radius: 4px;
  }
  .adv-preview {
    margin: 8px 0 0;
  }
  .meta-mono {
    font-family: var(--font-mono);
    font-size: 12.5px;
    color: var(--text);
  }
</style>
