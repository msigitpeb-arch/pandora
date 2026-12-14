<script lang="ts">
  import SidebarDiscoveredBanner from '$lib/components/SidebarDiscoveredBanner.svelte';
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
    onSelectProject: (id: number) => void;
    onOpenNewOrch: (projectId?: number, baseBranch?: string) => void;
    onToggleFold: (orchId: number) => void;
    onOpenRow: (row: SidebarRow) => void;
    onSetShowDiscovered: (projectId: number, value: 'hidden' | 'shown') => void;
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
    onSelectProject,
    onOpenNewOrch,
    onToggleFold,
    onOpenRow,
    onSetShowDiscovered,
    onRemoveProject
  }: Props = $props();

  let projectFolded = $state(false);
  const summary = $derived(summarizeDiscoveredWorktrees(discoveredGroups));
  const showBanner = $derived(
    Boolean(activeProject) && shouldShowDiscoveredBanner(showDiscovered, summary.total)
  );
  const discoveredItems = $derived<DiscoveredWorktree[]>(
    activeProject && shouldShowDiscoveredRows(showDiscovered, summary.total) ? summary.items : []
  );
</script>

<aside class="sidebar" aria-label="Project dan workspace">
  <div class="top-row">
    <button type="button" class="search-btn" aria-label="Cari (Ctrl K)" onclick={onOpenSearch}>
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <circle cx="11" cy="11" r="7"></circle>
        <path d="m20 20-3.5-3.5"></path>
      </svg>
      <span class="search-text">Cari</span>
      <kbd class="kbd">Ctrl K</kbd>
    </button>
    <button
      type="button"
      class="collapse-btn"
      aria-label="Perkecil sidebar"
      title="Perkecil sidebar"
      onclick={onCollapse}
    >
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <rect x="3" y="4" width="18" height="16" rx="2"></rect>
        <path d="M9 4v16"></path>
      </svg>
    </button>
  </div>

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

  {#if projects.length === 0}
    <p class="empty-ws">Belum ada workspace</p>
  {:else if !projectFolded}
    <SidebarList
      {rows}
      {discoveredItems}
      {onToggleFold}
      {onOpenRow}
      onOpenDiscovered={(wt) => onOpenNewOrch(activeProject?.id, wt.branch)}
    />
  {/if}

  <div class="spacer"></div>
  <p class="cli-note">Login dikelola CLI resmi. Pandora tidak menyimpan token.</p>
</aside>

<style>
  .sidebar {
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
  .top-row {
    display: flex;
    gap: 6px;
    align-items: center;
  }
  .search-btn {
    flex: 1;
    min-width: 0;
    height: 34px;
    display: flex;
    align-items: center;
    gap: 8px;
    background: var(--bg);
    border: 1px solid var(--line-strong);
    border-radius: 10px;
    color: var(--faint);
    padding: 0 10px;
    font-size: 13px;
    font-family: inherit;
    text-align: left;
  }
  .search-btn:hover {
    border-color: var(--muted);
    color: var(--text);
  }
  .search-text {
    flex: 1;
  }
  .kbd {
    font-family: var(--font-mono);
    font-size: 10.5px;
    color: var(--muted);
    border: 1px solid var(--line-strong);
    border-radius: 5px;
    padding: 0 5px;
    background: var(--side);
  }
  .collapse-btn {
    width: 32px;
    height: 32px;
    flex: none;
    border-radius: 8px;
    color: var(--muted);
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .collapse-btn:hover {
    background: var(--hover);
    color: var(--text);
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
</style>
