<script lang="ts">
  import SidebarDiscoveredBanner from '$lib/components/SidebarDiscoveredBanner.svelte';
  import SidebarDropOverlay from '$lib/components/SidebarDropOverlay.svelte';
  import SidebarHeader from '$lib/components/SidebarHeader.svelte';
  import SidebarList from '$lib/components/SidebarList.svelte';
  import SidebarProject from '$lib/components/SidebarProject.svelte';
  import type { DiscoveredWorktree, DiscoveredWorktreeGroup } from '$lib/ipc/types';
  import type { ProjectInfo } from '$lib/stores/coreLogic';
  import {
    shouldShowDiscoveredBanner,
    shouldShowDiscoveredRows,
    summarizeDiscoveredWorktrees,
    type ShowDiscoveredSetting
  } from '$lib/stores/discoveredWorktreesLogic';
  import type { SidebarRow } from '$lib/stores/sidebarLogic';

  interface Props {
    projects: ProjectInfo[];
    activeProject: ProjectInfo | null;
    rows: SidebarRow[];
    discoveredGroups: DiscoveredWorktreeGroup[];
    showDiscovered: ShowDiscoveredSetting;
    onCollapse: () => void;
    onOpenSearch: () => void;
    onOpenAddProject: () => void;
    onAddProjectPath?: (path: string) => Promise<ProjectInfo>;
    onSelectProject: (id: number) => void;
    onOpenNewOrch: (projectId?: number, baseBranch?: string) => void;
    onToggleFold: (orchId: number) => void;
    onOpenRow: (row: SidebarRow) => void;
    onSetShowDiscovered: (projectId: number, value: 'hidden' | 'shown') => Promise<void> | void;
    onRemoveProject: (projectId: number) => void;
  }

  let {
    projects,
    activeProject,
    rows,
    discoveredGroups,
    showDiscovered,
    onCollapse,
    onOpenSearch,
    onOpenAddProject,
    onAddProjectPath,
    onSelectProject,
    onOpenNewOrch,
    onToggleFold,
    onOpenRow,
    onSetShowDiscovered,
    onRemoveProject
  }: Props = $props();

  let sidebarEl: HTMLElement | undefined = $state();
  let projectFolded = $state(false);

  const summary = $derived(summarizeDiscoveredWorktrees(discoveredGroups));
  const showBanner = $derived(
    Boolean(activeProject) && shouldShowDiscoveredBanner(showDiscovered, summary.total)
  );
  const discoveredItems = $derived<DiscoveredWorktree[]>(
    activeProject && shouldShowDiscoveredRows(showDiscovered, summary.total) ? summary.items : []
  );
</script>

<aside bind:this={sidebarEl} class="sidebar" aria-label="Project dan workspace">
  <SidebarHeader {onOpenSearch} {onCollapse} />

  <SidebarProject
    {projects}
    {activeProject}
    {projectFolded}
    {showDiscovered}
    {onOpenAddProject}
    {onSelectProject}
    onToggleFoldProject={() => (projectFolded = !projectFolded)}
    onOpenNewOrch={(projectId) => onOpenNewOrch(projectId)}
    onToggleDiscovered={(projectId) =>
      onSetShowDiscovered(projectId, showDiscovered === 'shown' ? 'hidden' : 'shown')}
    {onRemoveProject}
  />

  {#if activeProject && showBanner}
    <SidebarDiscoveredBanner
      {summary}
      {showDiscovered}
      onHide={() => onSetShowDiscovered(activeProject.id, 'hidden')}
      onShow={() => onSetShowDiscovered(activeProject.id, 'shown')}
    />
  {/if}

  <SidebarDropOverlay targetEl={sidebarEl} {onAddProjectPath} />

  {#if projects.length === 0}
    <p class="empty-ws">Belum ada workspace</p>
  {:else}
    <div
      class="proj-collapse"
      class:open={!projectFolded}
      data-open={!projectFolded}
      inert={projectFolded}
    >
      <div class="proj-collapse-inner">
        <SidebarList
          {rows}
          {discoveredItems}
          {onToggleFold}
          {onOpenRow}
          onOpenDiscovered={(wt) => onOpenNewOrch(activeProject?.id, wt.branch)}
        />
      </div>
    </div>
  {/if}

  <div class="spacer"></div>
  <p class="cli-note">Login dikelola CLI resmi. Pandora tidak menyimpan token.</p>
</aside>

<style>
  .sidebar {
    position: relative;
    width: var(--sidebar-w);
    flex: none;
    background: var(--side);
    border-right: 1px solid var(--line);
    padding: 12px 10px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-height: 0;
  }
  .empty-ws {
    margin: 36px 0 0;
    text-align: center;
    color: var(--faint);
    font-size: 13px;
  }
  .spacer {
    flex: 1;
  }
  .cli-note {
    margin: 0;
    font-size: 11.5px;
    color: var(--faint);
    padding: 6px;
    line-height: 1.5;
  }
  .proj-collapse {
    display: grid;
    grid-template-rows: 0fr;
    opacity: 0;
    min-height: 0;
    transition:
      grid-template-rows var(--dur-row) var(--ease-out-expo),
      opacity var(--dur-row) var(--ease-out-expo);
  }
  .proj-collapse.open {
    grid-template-rows: 1fr;
    opacity: 1;
  }
  .proj-collapse-inner {
    overflow: hidden;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  @media (prefers-reduced-motion: reduce) {
    .proj-collapse {
      transition: none;
    }
  }
</style>
