<script lang="ts">
  import AddProjectClone from '$lib/components/AddProjectClone.svelte';
  import AddProjectLocal from '$lib/components/AddProjectLocal.svelte';
  import AddProjectNew from '$lib/components/AddProjectNew.svelte';
  import { hasTauriRuntime } from '$lib/ipc/client';
  import {
    addProjectSubmitLabel,
    validateAddProject,
    type AddProjectMode
  } from '$lib/stores/addProjectLogic';
  import { pickFolder } from '$lib/stores/coreActions';

  interface Props {
    open: boolean;
    onClose: () => void;
    onAdd: (path: string, name?: string) => Promise<unknown>;
    onClone: (url: string, parentDir: string, name?: string) => Promise<unknown>;
    onCreate: (parentDir: string, name: string) => Promise<unknown>;
  }

  let { open, onClose, onAdd, onClone, onCreate }: Props = $props();
  let dialogEl: HTMLDialogElement | undefined = $state();
  let mode = $state<AddProjectMode>('local');
  let path = $state('');
  let url = $state('');
  let parentDir = $state('');
  let name = $state('');
  let busy = $state(false);
  let error = $state('');

  const canBrowse = hasTauriRuntime();
  const submitLabel = $derived(addProjectSubmitLabel(mode, busy));

  $effect(() => {
    if (!dialogEl) return;
    if (open && !dialogEl.open) {
      mode = 'local';
      path = '';
      url = '';
      parentDir = '';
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
    if (e.clientY < r.top || e.clientY > r.bottom || e.clientX < r.left || e.clientX > r.right)
      onClose();
  }

  async function browse(target: 'path' | 'parent') {
    try {
      const picked = await pickFolder();
      if (!picked) return;
      if (target === 'path') path = picked;
      else parentDir = picked;
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    }
  }

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    const validationErr = validateAddProject(mode, path, url, parentDir, name);
    if (validationErr) {
      error = validationErr;
      return;
    }
    error = '';
    busy = true;
    try {
      if (mode === 'local') await onAdd(path.trim(), name.trim() || undefined);
      else if (mode === 'clone')
        await onClone(url.trim(), parentDir.trim(), name.trim() || undefined);
      else await onCreate(parentDir.trim(), name.trim());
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

    <div class="tabs" role="tablist" aria-label="Cara tambah project">
      {#each [['local', 'Folder lokal'], ['clone', 'Clone dari URL'], ['create', 'Project baru']] as [id, label] (id)}
        <button
          type="button"
          role="tab"
          aria-selected={mode === id}
          class="tab"
          class:active={mode === id}
          disabled={busy}
          onclick={() => {
            mode = id as AddProjectMode;
            error = '';
          }}
        >
          {label}
        </button>
      {/each}
    </div>

    {#if mode === 'local'}
      <AddProjectLocal
        {path}
        {name}
        {canBrowse}
        {busy}
        onChangePath={(v) => (path = v)}
        onChangeName={(v) => (name = v)}
        onBrowse={() => browse('path')}
      />
    {:else if mode === 'clone'}
      <AddProjectClone
        {url}
        {parentDir}
        {name}
        {canBrowse}
        {busy}
        onChangeUrl={(v) => (url = v)}
        onChangeParent={(v) => (parentDir = v)}
        onChangeName={(v) => (name = v)}
        onBrowse={() => browse('parent')}
      />
    {:else}
      <AddProjectNew
        {parentDir}
        {name}
        {canBrowse}
        {busy}
        onChangeParent={(v) => (parentDir = v)}
        onChangeName={(v) => (name = v)}
        onBrowse={() => browse('parent')}
      />
    {/if}

    {#if error}
      <p class="pandora-err" role="alert">{error}</p>
    {/if}

    <div class="pandora-modal-actions">
      <button type="button" class="pandora-btn-sec" onclick={onClose}>Batal</button>
      <button type="submit" class="pandora-btn-pri" disabled={busy}>{submitLabel}</button>
    </div>
  </form>
</dialog>

<style>
  .tabs {
    display: flex;
    gap: 4px;
    padding: 4px;
    border-radius: var(--radius-pill);
    border: 1px solid var(--line-strong);
    background: var(--bg);
    width: fit-content;
  }
  .tab {
    height: 28px;
    padding: 0 12px;
    border: none;
    border-radius: var(--radius-pill);
    background: transparent;
    color: var(--muted);
    font-size: 13px;
    font-family: inherit;
    transition:
      background var(--motion-fast),
      color var(--motion-fast);
  }
  .tab.active {
    background: var(--text);
    color: var(--bg);
    font-weight: 500;
  }
  @media (prefers-reduced-motion: reduce) {
    .tab {
      transition: none;
    }
  }
</style>
