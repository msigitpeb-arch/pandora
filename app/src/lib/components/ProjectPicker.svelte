<script lang="ts">
  import type { ProjectInfo } from '$lib/stores/coreLogic';

  interface Props {
    projects: ProjectInfo[];
    selectedProjectValue: string;
    newPath: string;
    newName: string;
    branches: string[];
    selectedBranch: string;
    loadingBranches: boolean;
    onSelectProject: (val: string) => void;
    onChangeNewPath: (val: string) => void;
    onChangeNewName: (val: string) => void;
    onSelectBranch: (val: string) => void;
  }

  let {
    projects,
    selectedProjectValue,
    newPath,
    newName,
    branches,
    selectedBranch,
    loadingBranches,
    onSelectProject,
    onChangeNewPath,
    onChangeNewName,
    onSelectBranch
  }: Props = $props();

  const isNew = $derived(selectedProjectValue === '__new__');
</script>

<div class="pandora-field">
  <label for="new-ws-project">Project</label>
  <select
    id="new-ws-project"
    value={selectedProjectValue}
    onchange={(e) => onSelectProject((e.currentTarget as HTMLSelectElement).value)}
  >
    {#each projects as proj (proj.id)}
      <option value={String(proj.id)}>{proj.name}</option>
    {/each}
    <option value="__new__">+ Tambah project…</option>
  </select>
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

<div class="pandora-field">
  <label for="new-ws-branch">Branch dari</label>
  {#if isNew}
    <select id="new-ws-branch" disabled>
      <option value="">branch default</option>
    </select>
  {:else}
    <select
      id="new-ws-branch"
      value={selectedBranch}
      disabled={loadingBranches}
      onchange={(e) => onSelectBranch((e.currentTarget as HTMLSelectElement).value)}
    >
      {#each branches as br (br)}
        <option value={br}>{br}</option>
      {/each}
    </select>
  {/if}
</div>
