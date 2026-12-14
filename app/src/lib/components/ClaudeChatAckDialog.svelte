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
  aria-labelledby="claude-ack-title"
  onclose={onClose}
  onclick={(e) => {
    if (e.target === dialogEl) onClose();
  }}
>
  <div class="pandora-form">
    <div class="pandora-modal-head">
      <h2 id="claude-ack-title">Aktifkan chat terstruktur {agent?.name ?? 'Claude'}?</h2>
      <button type="button" class="pandora-modal-close" aria-label="Tutup" onclick={onClose}>
        <X size={16} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </div>
    <p class="pandora-modal-desc">
      Chat terstruktur menjalankan <code>claude</code> dalam mode stream-json, fitur headless resmi Claude
      Code.
    </p>
    <p class="pandora-modal-desc">
      Login tetap di CLI claude. Pandora tidak membaca token dan tidak memanggil API Anthropic.
    </p>
    <p class="pandora-modal-desc">
      Pemakaian dihitung ke kuota langgananmu seperti di terminal. Izin tool tetap ditanyakan di
      chat kecuali bypass kamu nyalakan.
    </p>
    <div class="pandora-modal-actions">
      <button type="button" class="pandora-btn-sec" onclick={onClose}>Batal</button>
      <button
        type="button"
        class="pandora-btn-pri"
        disabled={busy}
        onclick={() => void confirmEnable()}
      >
        {busy ? 'Menyimpan...' : 'Aktifkan'}
      </button>
    </div>
  </div>
</dialog>

<style>
  code {
    font-family: var(--font-mono);
    font-size: 12.5px;
    color: var(--text);
  }
</style>
