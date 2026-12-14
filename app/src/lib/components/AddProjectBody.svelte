<script lang="ts">
  import AddProjectCards from '$lib/components/AddProjectCards.svelte';
  import AddProjectClone from '$lib/components/AddProjectClone.svelte';
  import AddProjectLocal from '$lib/components/AddProjectLocal.svelte';
  import AddProjectNew from '$lib/components/AddProjectNew.svelte';
  import type { AddProjectStage, AddProjectView } from '$lib/stores/addProjectLogic';

  interface Props {
    view: AddProjectView;
    stage: AddProjectStage;
    busy: boolean;
    canBrowse: boolean;
    path: string;
    url: string;
    parentDir: string;
    name: string;
    onPickFolder: () => void;
    onPickMode: (mode: 'clone' | 'create') => void;
    onChangePath: (v: string) => void;
    onChangeUrl: (v: string) => void;
    onChangeParent: (v: string) => void;
    onChangeName: (v: string) => void;
    onBrowse: (target: 'path' | 'parent') => void;
  }

  let {
    view,
    stage,
    busy,
    canBrowse,
    path,
    url,
    parentDir,
    name,
    onPickFolder,
    onPickMode,
    onChangePath,
    onChangeUrl,
    onChangeParent,
    onChangeName,
    onBrowse
  }: Props = $props();
</script>

{#if view === 'cards'}
  <p class="pandora-modal-desc">Tambahkan project untuk mulai bekerja.</p>
  <AddProjectCards
    {stage}
    {onPickFolder}
    onPickClone={() => onPickMode('clone')}
    onPickCreate={() => onPickMode('create')}
  />
{:else if view === 'local'}
  <AddProjectLocal
    {path}
    {name}
    {canBrowse}
    {busy}
    {onChangePath}
    {onChangeName}
    onBrowse={() => onBrowse('path')}
  />
{:else if view === 'clone'}
  <AddProjectClone
    {url}
    {parentDir}
    {name}
    {canBrowse}
    {busy}
    {onChangeUrl}
    {onChangeParent}
    {onChangeName}
    onBrowse={() => onBrowse('parent')}
  />
{:else}
  <AddProjectNew
    {parentDir}
    {name}
    {canBrowse}
    {busy}
    {onChangeParent}
    {onChangeName}
    onBrowse={() => onBrowse('parent')}
  />
{/if}
