<script lang="ts">
  import type { ProjectInfo } from '$lib/stores/coreLogic';
  import { projectAvatarColor } from '$lib/stores/sidebarLogic';

  interface Props {
    projects: ProjectInfo[];
    selectedProjectValue: string;
    newPath: string;
    newName: string;
    onSelectProject: (val: string) => void;
    onChangeNewPath: (val: string) => void;
    onChangeNewName: (val: string) => void;
  }

  let {
    projects,
    selectedProjectValue,
    newPath,
    newName,
    onSelectProject,
    onChangeNewPath,
    onChangeNewName
  }: Props = $props();

  const isNew = $derived(selectedProjectValue === '__new__');
  const activeProj = $derived(projects.find((p) => String(p.id) === selectedProjectValue) ?? null);
</script>

<div class="pandora-field">
  <label for="new-ws-project">Project</label>
  <div class="proj-select-wrap" title={activeProj ? `${activeProj.name} · ${activeProj.path}` : ''}>
    {#if activeProj}
      <span
        class="proj-avatar"
        style:background={projectAvatarColor(activeProj.name)}
        aria-hidden="true"
      >
        {activeProj.name.slice(0, 1).toUpperCase()}
      </span>
    {/if}
    <select
      id="new-ws-project"
      class:has-avatar={Boolean(activeProj)}
      value={selectedProjectValue}
      onchange={(e) => onSelectProject((e.currentTarget as HTMLSelectElement).value)}
    >
      {#each projects as proj (proj.id)}
        <option value={String(proj.id)}>{proj.name}</option>
      {/each}
      <option value="__new__">+ Tambah project…</option>
    </select>
  </div>
</div>

{#if isNew}
  <div class="pandora-field">
    <label for="new-ws-proj-path">Path repo</label>
    <input
      id="new-ws-proj-path"
      value={newPath}
      placeholder="D:\WorkStation\repo-anda"
      autocomplete="off"
      oninput={(e) => onChangeNewPath((e.currentTarget as HTMLInputElement).value)}
    />
  </div>

  <div class="pandora-field">
    <label for="new-ws-proj-name">Nama tampilan (opsional)</label>
    <input
      id="new-ws-proj-name"
      value={newName}
      placeholder="Kosongkan untuk pakai nama folder"
      autocomplete="off"
      oninput={(e) => onChangeNewName((e.currentTarget as HTMLInputElement).value)}
    />
  </div>
{/if}

<style>
  .proj-select-wrap {
    position: relative;
    display: flex;
    align-items: center;
  }

  .proj-avatar {
    position: absolute;
    left: 12px;
    width: 18px;
    height: 18px;
    border-radius: 4px;
    color: var(--text);
    font-size: 10.5px;
    font-weight: 600;
    display: flex;
    align-items: center;
    justify-content: center;
    pointer-events: none;
  }

  select {
    width: 100%;
    height: 36px;
    padding: 0 12px;
  }

  select.has-avatar {
    padding-left: 38px;
  }
</style>
