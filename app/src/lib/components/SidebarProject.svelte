<script lang="ts">
  import type { ProjectInfo } from '$lib/stores/coreLogic';
  import { formatRelativeAge } from '$lib/stores/sidebarLogic';

  interface Props {
    projects: ProjectInfo[];
    activeProject: ProjectInfo | null;
    onOpenAddProject: () => void;
    onSelectProject: (id: number) => void;
    onOpenNewOrch: () => void;
  }

  let { projects, activeProject, onOpenAddProject, onSelectProject, onOpenNewOrch }: Props =
    $props();
</script>

<div class="section-head">
  <span>Projects</span>
  <button
    type="button"
    class="add-proj"
    aria-label="Tambah project"
    title="Tambah project"
    onclick={onOpenAddProject}
  >
    +
  </button>
</div>

{#if projects.length > 0 && activeProject}
  {#if projects.length > 1}
    <div class="proj-tabs">
      {#each projects as proj (proj.id)}
        <button
          type="button"
          class="proj-chip"
          class:active={proj.id === activeProject.id}
          onclick={() => onSelectProject(proj.id)}
        >
          {proj.name}
        </button>
      {/each}
    </div>
  {/if}
  <div class="proj-name">
    <span class="proj-badge" aria-hidden="true">{activeProject.name.slice(0, 1).toUpperCase()}</span
    >
    <span class="proj-label">{activeProject.name}</span>
  </div>
  <div class="branch-row">
    <span>{activeProject.branch}{activeProject.dirty ? ' *' : ''}</span>
    <span class="mono-age">{formatRelativeAge(activeProject.created_at)}</span>
  </div>
{:else}
  <p class="no-proj">Belum ada project terdaftar.</p>
{/if}

<button type="button" class="new-orch-btn" disabled={!activeProject} onclick={onOpenNewOrch}>
  <span class="plus" aria-hidden="true">+</span>
  <span>Orchestrator baru</span>
</button>

<style>
  .section-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 12px 6px 4px;
    color: var(--muted);
    font-size: 12px;
  }
  .add-proj {
    width: 28px;
    height: 28px;
    border: none;
    border-radius: 7px;
    background: transparent;
    color: var(--muted);
    font-size: 16px;
  }
  .add-proj:hover {
    background: var(--hover);
    color: var(--text);
  }
  .proj-tabs {
    display: flex;
    gap: 4px;
    flex-wrap: wrap;
    padding: 0 4px;
  }
  .proj-chip {
    border: 1px solid var(--line);
    border-radius: var(--radius-pill);
    background: transparent;
    color: var(--muted);
    font-size: 11px;
    padding: 2px 8px;
  }
  .proj-chip.active {
    background: var(--hover);
    color: var(--text);
    border-color: var(--line-strong);
  }
  .proj-name {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 4px 6px;
    font-weight: 600;
    font-size: 13.5px;
  }
  .proj-badge {
    width: 18px;
    height: 18px;
    border-radius: 5px;
    background: var(--hover);
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 10px;
  }
  .proj-label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .branch-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 4px 10px;
    color: var(--faint);
    font-size: 13px;
  }
  .mono-age {
    font-family: var(--font-mono);
    font-size: 11px;
    color: var(--faint);
  }
  .no-proj {
    margin: 4px 6px;
    font-size: 12.5px;
    color: var(--faint);
  }
  .new-orch-btn {
    height: 34px;
    flex: none;
    margin-bottom: 2px;
    display: flex;
    align-items: center;
    gap: 8px;
    border: 1px dashed var(--line-strong);
    border-radius: 10px;
    background: transparent;
    color: var(--muted);
    padding: 0 10px;
    font-size: 13px;
    font-family: inherit;
    text-align: left;
  }
  .new-orch-btn:hover:not(:disabled) {
    border-color: var(--muted);
    color: var(--text);
  }
  .plus {
    font-size: 15px;
  }
</style>
