<script lang="ts">
  import { X } from '@lucide/svelte';
  import '$lib/styles/dialog.css';
  import type { AgentInfo } from '$lib/stores/coreLogic';

  let {
    agent,
    onClose,
    onConfirm
  }: {
    agent: AgentInfo | null;
    onClose: () => void;
    onConfirm: () => Promise<void>;
  } = $props();

  let dialogEl: HTMLDialogElement | undefined = $state();
  let busy = $state(false);

  $effect(() => {
    if (!dialogEl) return;
    if (agent && !dialogEl.open) dialogEl.showModal();
    else if (!agent && dialogEl.open) dialogEl.close();
  });

  async function confirmEnable() {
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
  aria-labelledby="bypass-title"
  onclose={onClose}
  onclick={(e) => {
    if (e.target === dialogEl) onClose();
  }}
>
  <div class="pandora-form">
    <div class="pandora-modal-head">
      <h2 id="bypass-title">Nyalakan bypass izin untuk {agent?.name ?? ''}?</h2>
      <button type="button" class="pandora-modal-close" aria-label="Tutup" onclick={onClose}>
        <X size={16} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </div>
    <p class="pandora-modal-desc">
      Agent akan dijalankan tanpa meminta izin sebelum menjalankan perintah shell atau mengubah
      file. Risiko kerusakan data dan pelanggaran ToS akun provider sepenuhnya menjadi tanggung
      jawab user. Gunakan hanya pada folder sandbox.
    </p>
    <div class="pandora-modal-actions">
      <button type="button" class="pandora-btn-sec" onclick={onClose}>Batal</button>
      <button
        type="button"
        class="confirm-amber"
        disabled={busy}
        onclick={() => void confirmEnable()}
      >
        {busy ? 'Menyimpan...' : 'Ya, nyalakan bypass'}
      </button>
    </div>
  </div>
</dialog>

<style>
  .confirm-amber {
    height: 34px;
    padding: 0 14px;
    border-radius: 9px;
    background: var(--amber);
    color: var(--accent-ink);
    font-size: 13px;
    font-weight: 600;
  }
  .confirm-amber:hover:not(:disabled) {
    filter: brightness(1.06);
  }
</style>
