<script lang="ts">
  import { onMount } from 'svelte';
  import { FolderPlus } from '@lucide/svelte';
  import Spinner from '$lib/components/Spinner.svelte';
  import {
    addProjectStatusLabel,
    folderBasename,
    formatAddProjectError,
    type AddProjectStage
  } from '$lib/stores/addProjectLogic';
  import type { ProjectInfo } from '$lib/stores/coreLogic';
  import { subscribeSidebarDragDrop } from '$lib/stores/sidebarDragDrop';
  import { toastStore } from '$lib/stores/toast.svelte';

  interface Props {
    targetEl: HTMLElement | undefined;
    onAddProjectPath?: (path: string) => Promise<ProjectInfo>;
  }

  let { targetEl, onAddProjectPath }: Props = $props();
  let dragOver = $state(false);
  let dropStage = $state<AddProjectStage>('idle');

  async function handleDroppedPaths(paths: string[]) {
    if (!onAddProjectPath || dropStage !== 'idle') return;
    for (const p of paths) {
      try {
        dropStage = 'scanning';
        const proj = await onAddProjectPath(p);
        dropStage = 'opening';
        toastStore.push({ title: 'Project ditambahkan', detail: proj.name || folderBasename(p) });
      } catch (err) {
        const msg = formatAddProjectError(err);
        toastStore.push({ variant: 'error', title: 'Project gagal ditambahkan', detail: msg });
      } finally {
        dropStage = 'idle';
      }
    }
  }

  onMount(() => {
    let active = true;
    let unlisten: (() => void) | undefined;
    void subscribeSidebarDragDrop(() => targetEl, {
      onOverChange: (over) => {
        if (active) dragOver = over;
      },
      onDrop: (paths) => void handleDroppedPaths(paths)
    }).then((fn) => {
      if (active) unlisten = fn;
      else fn();
    });
    return () => {
      active = false;
      unlisten?.();
    };
  });
</script>

{#if dropStage !== 'idle'}
  <div class="drop-status" role="status">
    <Spinner size={14} delayed={dropStage === 'scanning'} />
    <span>{addProjectStatusLabel(dropStage)}</span>
  </div>
{/if}

{#if dragOver}
  <div class="drop-overlay" aria-hidden="true">
    <FolderPlus size={24} strokeWidth={1.75} />
    <span>Lepas untuk menambah project</span>
  </div>
{/if}

<style>
  .drop-status {
    height: 34px;
    padding: 0 10px;
    border-radius: var(--radius-md);
    background: var(--field);
    border: 1px solid var(--line-strong);
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 12px;
    color: var(--muted);
  }

  .drop-overlay {
    position: absolute;
    inset: 8px;
    z-index: 20;
    border-radius: var(--radius);
    background: color-mix(in srgb, var(--hover) 60%, transparent);
    border: 1.5px dashed var(--line-strong);
    color: var(--text);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    font-size: 13px;
    font-weight: 500;
    pointer-events: none;
  }
</style>
