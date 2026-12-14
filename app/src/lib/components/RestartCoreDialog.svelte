<script lang="ts">
  import { X } from '@lucide/svelte';
  import '$lib/styles/dialog.css';

  let {
    open,
    onClose,
    onConfirm
  }: {
    open: boolean;
    onClose: () => void;
    onConfirm: () => Promise<void>;
  } = $props();

  let dialogEl: HTMLDialogElement | undefined = $state();
  let busy = $state(false);

  $effect(() => {
    if (!dialogEl) return;
    if (open && !dialogEl.open) dialogEl.showModal();
    else if (!open && dialogEl.open) dialogEl.close();
  });

  async function confirmRestart() {
    if (busy) return;
    busy = true;
    try {
      await onConfirm();
      onClose();
    } finally {
      busy = false;
    }
  }
</script>

<dialog
  bind:this={dialogEl}
  class="pandora-modal"
  closedby="any"
  aria-labelledby="restart-core-title"
  onclose={onClose}
  onclick={(e) => {
    if (e.target === dialogEl) onClose();
  }}
>
  <div class="pandora-form">
    <div class="pandora-modal-head">
      <h2 id="restart-core-title">Restart pandora-core?</h2>
      <button type="button" class="pandora-modal-close" aria-label="Tutup" onclick={onClose}>
        <X size={16} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </div>
    <p class="pandora-modal-desc">
      Semua koneksi IPC dan sesi terminal aktif akan dimulai ulang sebentar. Layout dan data project
      tetap tersimpan.
    </p>
    <div class="pandora-modal-actions">
      <button type="button" class="pandora-btn-sec" onclick={onClose}>Batal</button>
      <button
        type="button"
        class="pandora-btn-pri"
        disabled={busy}
        onclick={() => void confirmRestart()}
      >
        {busy ? 'Memulai ulang...' : 'Restart core'}
      </button>
    </div>
  </div>
</dialog>
