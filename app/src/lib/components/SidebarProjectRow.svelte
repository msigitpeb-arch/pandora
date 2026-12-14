<script lang="ts">
  import SidebarProjectMenu from '$lib/components/SidebarProjectMenu.svelte';
  import type { ProjectInfo } from '$lib/stores/coreLogic';
  import type { ShowDiscoveredSetting } from '$lib/stores/discoveredWorktreesLogic';
  import { projectAvatarColor } from '$lib/stores/sidebarLogic';

  interface Props {
    proj: ProjectInfo;
    isActive: boolean;
    projectFolded: boolean;
    showDiscovered: ShowDiscoveredSetting;
    menuOpen: boolean;
    onSelect: () => void;
    onToggleFold: () => void;
    onToggleMenu: () => void;
    onCloseMenu: () => void;
    onOpenNewOrch: () => void;
    onToggleDiscovered: () => void;
    onRemoveProject: () => void;
  }

  let {
    proj,
    isActive,
    projectFolded,
    showDiscovered,
    menuOpen,
    onSelect,
    onToggleFold,
    onToggleMenu,
    onCloseMenu,
    onOpenNewOrch,
    onToggleDiscovered,
    onRemoveProject
  }: Props = $props();
</script>

<div class="proj-row" class:active={isActive} class:menu-open={menuOpen}>
  <button type="button" class="proj-main" onclick={onSelect}>
    <span class="proj-avatar" style:background={projectAvatarColor(proj.name)} aria-hidden="true">
      {proj.name.slice(0, 1).toUpperCase()}
    </span>
    <span class="proj-label">{proj.name}</span>
  </button>

  <div class="proj-actions">
    {#if isActive}
      <button
        type="button"
        class="act-btn"
        aria-label={projectFolded ? 'Buka daftar workspace' : 'Lipat daftar workspace'}
        aria-expanded={!projectFolded}
        onclick={onToggleFold}
      >
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.75"
          stroke-linecap="round"
          stroke-linejoin="round"
          class="chev"
          class:shut={projectFolded}
          aria-hidden="true"
        >
          <path d="m6 9 6 6 6-6"></path>
        </svg>
      </button>
    {/if}
    <button
      type="button"
      class="act-btn"
      aria-label="Menu project {proj.name}"
      aria-expanded={menuOpen}
      onclick={onToggleMenu}
    >
      <svg
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="1"></circle>
        <circle cx="19" cy="12" r="1"></circle>
        <circle cx="5" cy="12" r="1"></circle>
      </svg>
    </button>
    <button
      type="button"
      class="act-btn"
      aria-label="Buat workspace di {proj.name}"
      onclick={onOpenNewOrch}
    >
      <svg
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="M12 5v14"></path>
        <path d="M5 12h14"></path>
      </svg>
    </button>
  </div>

  {#if menuOpen}
    <SidebarProjectMenu
      showDiscovered={isActive ? showDiscovered : null}
      {onToggleDiscovered}
      {onRemoveProject}
      onClose={onCloseMenu}
    />
  {/if}
</div>

<style>
  .proj-row {
    position: relative;
    height: 32px;
    display: flex;
    align-items: center;
    border-radius: 8px;
    padding: 0 4px;
    transition: background 100ms;
  }

  .proj-row:hover {
    background: var(--hover);
  }

  .proj-main {
    flex: 1;
    min-width: 0;
    height: 100%;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0 4px;
    text-align: left;
  }

  .proj-avatar {
    width: 18px;
    height: 18px;
    border-radius: 4px;
    color: var(--text);
    font-size: 10.5px;
    font-weight: 600;
    display: flex;
    align-items: center;
    justify-content: center;
    flex: none;
  }

  .proj-label {
    font-size: 14px;
    font-weight: 600;
    color: var(--text);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .proj-actions {
    display: flex;
    align-items: center;
    gap: 2px;
    opacity: 0;
    transition: opacity 100ms;
  }

  .proj-row:hover .proj-actions,
  .proj-row:focus-within .proj-actions,
  .proj-row.menu-open .proj-actions {
    opacity: 1;
  }

  .act-btn {
    width: 24px;
    height: 24px;
    border-radius: 6px;
    color: var(--muted);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .act-btn:hover {
    background: var(--raised);
    color: var(--text);
  }

  .chev {
    transition: transform 150ms;
  }

  .chev.shut {
    transform: rotate(-90deg);
  }
</style>
