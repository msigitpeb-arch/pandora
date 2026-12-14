<script lang="ts">
  import { Check, ChevronDown, FolderPlus } from '@lucide/svelte';
  import { pop } from '$lib/motion/transitions';
  import type { ProjectInfo } from '$lib/stores/coreLogic';
  import { projectAvatarColor } from '$lib/stores/sidebarLogic';

  interface Props {
    projects: ProjectInfo[];
    selectedProjectValue: string;
    onSelectProject: (val: string) => void;
    onOpenAddProject?: () => void;
  }

  let { projects, selectedProjectValue, onSelectProject, onOpenAddProject }: Props = $props();
  let open = $state(false);
  let wrapEl: HTMLDivElement | undefined = $state();

  const activeProj = $derived(projects.find((p) => String(p.id) === selectedProjectValue) ?? null);

  $effect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (wrapEl && !wrapEl.contains(e.target as Node)) open = false;
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        open = false;
      }
    };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey, true);
    };
  });

  function chooseProject(id: string) {
    open = false;
    onSelectProject(id);
  }

  function chooseAddProject() {
    open = false;
    onOpenAddProject?.();
  }
</script>

<div class="pandora-field" bind:this={wrapEl}>
  <label id="new-ws-project-label" for="new-ws-project">Project</label>
  <div class="combo-wrap">
    <button
      id="new-ws-project"
      type="button"
      role="combobox"
      aria-labelledby="new-ws-project-label"
      aria-expanded={open}
      aria-controls="new-ws-project-list"
      class="combo-trigger"
      title={activeProj ? `${activeProj.name} · ${activeProj.path}` : ''}
      onclick={() => (open = !open)}
    >
      {#if activeProj}
        <span
          class="proj-avatar"
          style:background={projectAvatarColor(activeProj.name)}
          aria-hidden="true"
        >
          {activeProj.name.slice(0, 1).toUpperCase()}
        </span>
        <span class="proj-name">{activeProj.name}</span>
      {:else}
        <span class="proj-placeholder">Pilih project…</span>
      {/if}
      <ChevronDown size={14} strokeWidth={1.75} class="chev" aria-hidden="true" />
    </button>

    {#if open}
      <div
        id="new-ws-project-list"
        class="combo-list"
        role="listbox"
        aria-labelledby="new-ws-project-label"
        transition:pop={{ side: 'top', duration: 150 }}
      >
        {#each projects as proj (proj.id)}
          {@const selected = String(proj.id) === selectedProjectValue}
          <button
            type="button"
            role="option"
            aria-selected={selected}
            class="combo-opt"
            class:selected
            onclick={() => chooseProject(String(proj.id))}
          >
            <span
              class="proj-avatar"
              style:background={projectAvatarColor(proj.name)}
              aria-hidden="true"
            >
              {proj.name.slice(0, 1).toUpperCase()}
            </span>
            <span class="opt-name">{proj.name}</span>
            {#if selected}
              <Check size={14} strokeWidth={2} aria-hidden="true" />
            {/if}
          </button>
        {/each}
        <button
          type="button"
          role="option"
          aria-selected="false"
          class="combo-opt add-opt"
          onclick={chooseAddProject}
        >
          <FolderPlus size={14} strokeWidth={1.75} aria-hidden="true" />
          <span class="opt-name">Tambah project</span>
        </button>
      </div>
    {/if}
  </div>
</div>

<style>
  .combo-wrap {
    position: relative;
  }

  .combo-trigger {
    width: 100%;
    height: 36px;
    padding: 0 10px 0 12px;
    display: flex;
    align-items: center;
    gap: 8px;
    background: var(--field);
    border: 1px solid var(--line-strong);
    border-radius: 8px;
    color: var(--text);
    font-size: 14px;
    text-align: left;
  }

  .proj-avatar {
    width: 18px;
    height: 18px;
    border-radius: 4px;
    color: var(--text);
    font-size: 10.5px;
    font-weight: 600;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
  }

  .proj-name,
  .opt-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .proj-placeholder {
    flex: 1;
    color: var(--faint);
  }

  .combo-trigger :global(.chev) {
    color: var(--muted);
    flex: none;
  }

  .combo-list {
    position: absolute;
    z-index: 20;
    left: 0;
    right: 0;
    top: calc(100% + 4px);
    max-height: 220px;
    overflow: auto;
    padding: 4px;
    border-radius: 10px;
    background: var(--popover);
    border: 1px solid var(--line-strong);
    box-shadow: var(--shadow-popover);
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .combo-opt {
    width: 100%;
    min-height: 32px;
    padding: 4px 8px;
    border-radius: var(--radius-sm);
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 13.5px;
    color: var(--text);
    text-align: left;
  }

  .combo-opt:hover,
  .combo-opt.selected {
    background: var(--hover);
  }

  .add-opt {
    border-top: 1px solid var(--line);
    margin-top: 2px;
    padding-top: 6px;
    color: var(--muted);
  }

  .add-opt:hover {
    color: var(--text);
  }
</style>
