<script lang="ts">
  import SidebarList from '$lib/components/SidebarList.svelte';
  import SidebarProject from '$lib/components/SidebarProject.svelte';
  import type { ProjectInfo } from '$lib/stores/coreLogic';
  import type { SidebarRow } from '$lib/stores/sidebarLogic';

  interface Props {
    projects: ProjectInfo[];
    activeProject: ProjectInfo | null;
    rows: SidebarRow[];
    onCollapse: () => void;
    onOpenSearch: () => void;
    onOpenAddProject: () => void;
    onSelectProject: (id: number) => void;
    onOpenNewOrch: () => void;
    onToggleFold: (orchId: number) => void;
    onOpenRow: (row: SidebarRow) => void;
  }

  let {
    projects,
    activeProject,
    rows,
    onCollapse,
    onOpenSearch,
    onOpenAddProject,
    onSelectProject,
    onOpenNewOrch,
    onToggleFold,
    onOpenRow
  }: Props = $props();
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
        stroke-width="1.7"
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
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.7"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <rect x="3" y="4" width="18" height="16" rx="2"></rect>
        <path d="M9 4v16"></path>
      </svg>
    </button>
  </div>

  <SidebarProject {projects} {activeProject} {onOpenAddProject} {onSelectProject} {onOpenNewOrch} />

  <SidebarList {rows} {onToggleFold} {onOpenRow} />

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
    border: none;
    border-radius: 9px;
    background: transparent;
    color: var(--muted);
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .collapse-btn:hover {
    background: var(--hover);
    color: var(--text);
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
