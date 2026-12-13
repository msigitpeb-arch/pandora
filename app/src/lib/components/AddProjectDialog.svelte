<script lang="ts">
  interface Props {
    open: boolean;
    onClose: () => void;
    onAdd: (path: string, name?: string) => Promise<unknown>;
  }

  let { open, onClose, onAdd }: Props = $props();
  let dialogEl: HTMLDialogElement | undefined = $state();
  let path = $state('');
  let name = $state('');
  let busy = $state(false);
  let error = $state('');

  $effect(() => {
    if (!dialogEl) return;
    if (open && !dialogEl.open) {
      path = '';
      name = '';
      error = '';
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

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    const cleanPath = path.trim();
    if (!cleanPath) {
      error = 'Path folder repo git wajib diisi.';
      return;
    }
    busy = true;
    error = '';
    try {
      await onAdd(cleanPath, name.trim() || undefined);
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
  aria-labelledby="pandora-add-project-title"
  onclose={onClose}
  onclick={onBackdrop}
>
  <form class="pandora-form" onsubmit={submit}>
    <div class="pandora-modal-head">
      <h2 id="pandora-add-project-title">Tambah project</h2>
      <button type="button" class="pandora-modal-close" aria-label="Tutup dialog" onclick={onClose}>
        ×
      </button>
    </div>
    <p class="pandora-modal-desc">
      Masukkan folder repo git lokal. Pandora tidak mengirim kode keluar mesin.
    </p>

    <div class="pandora-field">
      <label for="add-project-path">Path repo</label>
      <input
        id="add-project-path"
        bind:value={path}
        placeholder="D:\WorkStation\repo-anda"
        autocomplete="off"
      />
    </div>

    <div class="pandora-field">
      <label for="add-project-name">Nama tampilan (opsional)</label>
      <input
        id="add-project-name"
        bind:value={name}
        placeholder="Kosongkan untuk pakai nama folder"
        autocomplete="off"
      />
    </div>

    {#if error}
      <p class="pandora-err" role="alert">{error}</p>
    {/if}

    <div class="pandora-modal-actions">
      <button type="button" class="pandora-btn-sec" onclick={onClose}>Batal</button>
      <button type="submit" class="pandora-btn-pri" disabled={busy}>
        {busy ? 'Menambahkan...' : 'Tambah project'}
      </button>
    </div>
  </form>
</dialog>
