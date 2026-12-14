<script lang="ts">
  import { ArrowLeft, X } from '@lucide/svelte';
  import AddProjectBody from '$lib/components/AddProjectBody.svelte';
  import Spinner from '$lib/components/Spinner.svelte';
  import { hasTauriRuntime } from '$lib/ipc/client';
  import {
    addProjectSubmitLabel,
    addProjectTitle,
    folderBasename,
    formatAddProjectError,
    validateAddProject,
    type AddProjectMode,
    type AddProjectStage,
    type AddProjectView
  } from '$lib/stores/addProjectLogic';
  import { pickFolder } from '$lib/stores/coreActions';
  import type { ProjectInfo } from '$lib/stores/coreLogic';
  import { isDialogBackdropClick } from '$lib/stores/newOrchLogic';
  import { toastStore } from '$lib/stores/toast.svelte';

  interface Props {
    open: boolean;
    onClose: () => void;
    onAdd: (path: string, name?: string) => Promise<ProjectInfo>;
    onClone: (url: string, parentDir: string, name?: string) => Promise<ProjectInfo>;
    onCreate: (parentDir: string, name: string) => Promise<ProjectInfo>;
  }

  let { open, onClose, onAdd, onClone, onCreate }: Props = $props();
  let dialogEl: HTMLDialogElement | undefined = $state();
  let view = $state<AddProjectView>('cards');
  let path = $state('');
  let url = $state('');
  let parentDir = $state('');
  let name = $state('');
  let busy = $state(false);
  let stage = $state<AddProjectStage>('idle');
  let error = $state('');

  const canBrowse = hasTauriRuntime();
  const isLocked = $derived(busy || stage !== 'idle');
  const submitLabel = $derived(
    view === 'cards' ? '' : addProjectSubmitLabel(view as AddProjectMode, busy)
  );

  $effect(() => {
    if (!dialogEl) return;
    if (open && !dialogEl.open) {
      view = 'cards';
      path = '';
      url = '';
      parentDir = '';
      name = '';
      error = '';
      stage = 'idle';
      busy = false;
      dialogEl.showModal();
    } else if (!open && dialogEl.open) {
      dialogEl.close();
    }
  });

  function onBackdrop(e: MouseEvent) {
    if (!isLocked && dialogEl && isDialogBackdropClick(dialogEl, e)) onClose();
  }

  async function handlePickFolderCard() {
    error = '';
    if (!canBrowse) {
      view = 'local';
      return;
    }
    try {
      stage = 'picking';
      const picked = await pickFolder();
      if (!picked) return;
      stage = 'scanning';
      const proj = await onAdd(picked);
      stage = 'opening';
      toastStore.push({
        title: 'Project ditambahkan',
        detail: proj.name || folderBasename(picked)
      });
      onClose();
    } catch (err) {
      const msg = formatAddProjectError(err);
      error = msg;
      toastStore.push({ variant: 'error', title: 'Project gagal ditambahkan', detail: msg });
    } finally {
      stage = 'idle';
    }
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
    if (view === 'cards') return;
    const mode = view as AddProjectMode;
    const validationErr = validateAddProject(mode, path, url, parentDir, name);
    if (validationErr) {
      error = validationErr;
      return;
    }
    error = '';
    busy = true;
    try {
      let proj: ProjectInfo;
      if (mode === 'local') proj = await onAdd(path.trim(), name.trim() || undefined);
      else if (mode === 'clone')
        proj = await onClone(url.trim(), parentDir.trim(), name.trim() || undefined);
      else proj = await onCreate(parentDir.trim(), name.trim());
      toastStore.push({
        title: 'Project ditambahkan',
        detail: mode === 'clone' ? 'Repo di-clone' : proj.name
      });
      onClose();
    } catch (err) {
      const msg = formatAddProjectError(err);
      error = msg;
      toastStore.push({ variant: 'error', title: 'Project gagal ditambahkan', detail: msg });
    } finally {
      busy = false;
    }
  }
</script>

<dialog
  bind:this={dialogEl}
  class="pandora-modal add-proj-dialog"
  closedby={isLocked ? 'none' : 'any'}
  aria-labelledby="pandora-add-project-title"
  onclose={onClose}
  onclick={onBackdrop}
>
  <form class="pandora-form" onsubmit={submit}>
    <div class="pandora-modal-head">
      {#if view !== 'cards'}
        <button
          type="button"
          class="back-btn"
          aria-label="Kembali"
          disabled={busy}
          onclick={() => {
            view = 'cards';
            error = '';
          }}
        >
          <ArrowLeft size={16} strokeWidth={1.75} aria-hidden="true" />
        </button>
      {/if}
      <h2 id="pandora-add-project-title">{addProjectTitle(view)}</h2>
      <button
        type="button"
        class="pandora-modal-close"
        aria-label="Tutup dialog"
        disabled={isLocked}
        onclick={onClose}
      >
        <X size={16} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </div>

    <AddProjectBody
      {view}
      {stage}
      {busy}
      {canBrowse}
      {path}
      {url}
      {parentDir}
      {name}
      onPickFolder={() => void handlePickFolderCard()}
      onPickMode={(mode) => {
        view = mode;
        error = '';
      }}
      onChangePath={(v) => (path = v)}
      onChangeUrl={(v) => (url = v)}
      onChangeParent={(v) => (parentDir = v)}
      onChangeName={(v) => (name = v)}
      onBrowse={(target) => void browse(target)}
    />

    {#if error}
      <p class="pandora-err" role="alert">{error}</p>
    {/if}

    {#if view !== 'cards'}
      <div class="pandora-modal-actions">
        <button type="button" class="pandora-btn-sec" disabled={busy} onclick={onClose}>
          Batal
        </button>
        <button type="submit" class="pandora-btn-pri submit-btn" disabled={busy}>
          {#if busy}
            <Spinner size={14} />
          {/if}
          <span>{submitLabel}</span>
        </button>
      </div>
    {/if}
  </form>
</dialog>

<style>
  .add-proj-dialog {
    width: min(512px, calc(100% - 48px));
  }

  .back-btn {
    width: 28px;
    height: 28px;
    border-radius: var(--radius-sm);
    color: var(--muted);
    font-size: 20px;
    line-height: 1;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .back-btn:hover:not(:disabled) {
    background: var(--hover);
    color: var(--text);
  }

  .submit-btn {
    display: inline-flex;
    align-items: center;
    gap: 8px;
  }
</style>
