<script lang="ts">
  import { Plus } from '@lucide/svelte';
  import SidebarProjectRow from '$lib/components/SidebarProjectRow.svelte';
  import type { ProjectInfo } from '$lib/stores/coreLogic';
  import type { ShowDiscoveredSetting } from '$lib/stores/discoveredWorktreesLogic';

  interface Props {
    projects: ProjectInfo[];
    activeProject: ProjectInfo | null;
    projectFolded: boolean;
    showDiscovered: ShowDiscoveredSetting;
    onOpenAddProject: () => void;
    onSelectProject: (id: number) => void;
    onToggleFoldProject: () => void;
    onOpenNewOrch: (projectId: number) => void;
    onToggleDiscovered: (projectId: number) => void;
    onRemoveProject: (projectId: number) => void;
  }

  let {
    projects,
    activeProject,
    projectFolded,
    showDiscovered,
    onOpenAddProject,
    onSelectProject,
    onToggleFoldProject,
    onOpenNewOrch,
    onToggleDiscovered,
    onRemoveProject
  }: Props = $props();

  let menuProjectId = $state<number | null>(null);
</script>

<div class="section-head">
  <span>Project</span>
  <button
    type="button"
    class="add-proj"
    aria-label="Tambah project"
    title="Tambah project"
    onclick={onOpenAddProject}
  >
    <Plus size={16} strokeWidth={1.75} aria-hidden="true" />
  </button>
</div>

{#if projects.length > 0}
  <div class="proj-list">
    {#each projects as proj (proj.id)}
      <SidebarProjectRow
        {proj}
        isActive={activeProject?.id === proj.id}
        {projectFolded}
        {showDiscovered}
        menuOpen={menuProjectId === proj.id}
        onSelect={() => onSelectProject(proj.id)}
        onToggleFold={onToggleFoldProject}
        onToggleMenu={() => (menuProjectId = menuProjectId === proj.id ? null : proj.id)}
        onCloseMenu={() => (menuProjectId = null)}
        onOpenNewOrch={() => onOpenNewOrch(proj.id)}
        onToggleDiscovered={() => onToggleDiscovered(proj.id)}
        onRemoveProject={() => onRemoveProject(proj.id)}
      />
    {/each}
  </div>
{/if}

<style>
  .section-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 8px 6px 2px;
    color: var(--muted);
    font-size: 12px;
  }

  .add-proj {
    width: 28px;
    height: 28px;
    border-radius: 6px;
    color: var(--muted);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .add-proj:hover {
    background: var(--hover);
    color: var(--text);
  }

  .proj-list {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
</style>
