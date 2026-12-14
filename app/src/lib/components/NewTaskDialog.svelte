<script lang="ts">
  import { X } from '@lucide/svelte';
  import '$lib/styles/dialog.css';
  import type { AgentInfo, Orchestrator } from '$lib/stores/coreLogic';

  let {
    open,
    orchestrators,
    defaultOrchId,
    agents,
    onClose,
    onCreate
  }: {
    open: boolean;
    orchestrators: Orchestrator[];
    defaultOrchId: number | null;
    agents: AgentInfo[];
    onClose: () => void;
    onCreate: (orchId: number, title: string, spec: string, agent: string | null) => Promise<void>;
  } = $props();

  let dialogEl: HTMLDialogElement | undefined = $state();
  let orchId = $state<number>(0);
  let title = $state('');
  let spec = $state('');
  let agent = $state('');
  let busy = $state(false);
  let error = $state('');

  $effect(() => {
    if (!dialogEl) return;
    if (open && !dialogEl.open) {
      orchId = defaultOrchId ?? orchestrators[0]?.id ?? 0;
      title = '';
      spec = '';
      agent = '';
      error = '';
      dialogEl.showModal();
    } else if (!open && dialogEl.open) {
      dialogEl.close();
    }
  });

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (!orchId || !title.trim() || busy) return;
    busy = true;
    error = '';
    try {
      await onCreate(orchId, title.trim(), spec.trim(), agent || null);
      onClose();
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    } finally {
      busy = false;
    }
  }
</script>

<dialog
  bind:this={dialogEl}
  class="pandora-modal"
  closedby="any"
  aria-labelledby="new-task-title"
  onclose={onClose}
  onclick={(e) => {
    if (e.target === dialogEl) onClose();
  }}
>
  <form class="pandora-form" onsubmit={submit}>
    <div class="pandora-modal-head">
      <h2 id="new-task-title">Task baru</h2>
      <button type="button" class="pandora-modal-close" aria-label="Tutup" onclick={onClose}>
        <X size={16} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </div>
    <label class="pandora-field">
      <span class="pandora-label">Orchestrator</span>
      <select bind:value={orchId}>
        {#each orchestrators as orch (orch.id)}
          <option value={orch.id}>O{orch.number} · {orch.agent}</option>
        {/each}
      </select>
    </label>
    <label class="pandora-field">
      <span class="pandora-label">Judul task</span>
      <input bind:value={title} required placeholder="Contoh: Tambah endpoint /api/orders" />
    </label>
    <label class="pandora-field">
      <span class="pandora-label">Spesifikasi</span>
      <textarea bind:value={spec} rows="3" placeholder="Rincian atau kriteria selesai"></textarea>
    </label>
    <label class="pandora-field">
      <span class="pandora-label">Agent worker (opsional)</span>
      <select bind:value={agent}>
        <option value="">Ikuti orchestrator</option>
        {#each agents as a (a.id)}
          <option value={a.id}>{a.name} ({a.id})</option>
        {/each}
      </select>
    </label>
    {#if error}
      <p class="pandora-err" role="status">{error}</p>
    {/if}
    <div class="pandora-modal-actions">
      <button type="button" class="pandora-btn-sec" onclick={onClose}>Batal</button>
      <button type="submit" class="pandora-btn-pri" disabled={busy || !orchId || !title.trim()}>
        {busy ? 'Menyimpan...' : 'Buat task'}
      </button>
    </div>
  </form>
</dialog>
