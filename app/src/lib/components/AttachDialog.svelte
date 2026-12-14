<script lang="ts">
  import { X } from '@lucide/svelte';
  import { isSensitiveAttachmentError, type AttachmentInfo } from '$lib/stores/composerLogic';

  interface Props {
    open: boolean;
    onClose: () => void;
    onAttach: (path: string, allowSensitive: boolean) => Promise<AttachmentInfo>;
  }

  let { open, onClose, onAttach }: Props = $props();
  let dialogEl: HTMLDialogElement | undefined = $state();
  let path = $state('');
  let busy = $state(false);
  let error = $state('');
  let sensitiveReason = $state('');

  $effect(() => {
    if (!dialogEl) return;
    if (open && !dialogEl.open) {
      path = '';
      error = '';
      sensitiveReason = '';
      dialogEl.showModal();
    } else if (!open && dialogEl.open) {
      dialogEl.close();
    }
  });

  function onBackdrop(e: MouseEvent) {
    if (e.target !== dialogEl || !dialogEl) return;
    const r = dialogEl.getBoundingClientRect();
    if (e.clientY < r.top || e.clientY > r.bottom || e.clientX < r.left || e.clientX > r.right) {
      onClose();
    }
  }

  async function runAttach(allowSensitive: boolean) {
    const clean = path.trim();
    if (!clean) {
      error = 'Path file wajib diisi.';
      return;
    }
    busy = true;
    error = '';
    try {
      await onAttach(clean, allowSensitive);
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!allowSensitive && isSensitiveAttachmentError(msg)) {
        sensitiveReason = msg;
      } else {
        error = msg;
      }
    } finally {
      busy = false;
    }
  }
</script>

<dialog
  bind:this={dialogEl}
  class="pandora-modal"
  closedby="any"
  aria-labelledby="pandora-attach-title"
  onclose={onClose}
  onclick={onBackdrop}
>
  <form
    class="pandora-form"
    onsubmit={(e) => {
      e.preventDefault();
      void runAttach(false);
    }}
  >
    <div class="pandora-modal-head">
      <h2 id="pandora-attach-title">Lampirkan file ke worktree</h2>
      <button type="button" class="pandora-modal-close" aria-label="Tutup dialog" onclick={onClose}>
        <X size={16} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </div>
    <p class="pandora-modal-desc">
      File disalin ke <code class="mono">.pandora/lampiran/</code>. File <code>.docx</code> dan
      <code>.xlsx</code> dikonversi lokal ke <code>.md</code> / <code>.csv</code>.
    </p>

    <div class="pandora-field">
      <label for="attach-file-path">Path file lokal</label>
      <input
        id="attach-file-path"
        bind:value={path}
        placeholder="C:\Users\...\dokumen.docx"
        autocomplete="off"
      />
    </div>

    {#if sensitiveReason}
      <div class="warn-box" role="alert">
        <p>Peringatan file sensitif ({sensitiveReason}). File ini mungkin berisi kredensial.</p>
        <button type="button" class="warn-btn" disabled={busy} onclick={() => void runAttach(true)}>
          Tetap lampirkan
        </button>
      </div>
    {/if}

    {#if error}
      <p class="pandora-err" role="alert">{error}</p>
    {/if}

    <div class="pandora-modal-actions">
      <button type="button" class="pandora-btn-sec" onclick={onClose}>Batal</button>
      <button type="submit" class="pandora-btn-pri" disabled={busy}>
        {busy ? 'Menyalin...' : 'Lampirkan'}
      </button>
    </div>
  </form>
</dialog>

<style>
  .mono,
  code {
    font-family: var(--font-mono);
    font-size: 12px;
  }
  .warn-box {
    background: var(--amber-bg);
    border: 1px solid var(--amber-line);
    color: var(--amber);
    border-radius: var(--radius-md);
    padding: 10px 12px;
    display: flex;
    flex-direction: column;
    gap: 8px;
    font-size: 12.5px;
  }
  .warn-box p {
    margin: 0;
  }
  .warn-btn {
    align-self: flex-start;
    height: 30px;
    padding: 0 12px;
    border: none;
    border-radius: var(--radius-pill);
    background: var(--amber);
    color: var(--accent-ink);
    font-weight: 500;
    font-family: inherit;
    font-size: 12px;
  }
</style>
