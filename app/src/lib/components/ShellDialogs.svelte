<script lang="ts">
  import AddProjectDialog from '$lib/components/AddProjectDialog.svelte';
  import JumpPalette from '$lib/components/JumpPalette.svelte';
  import NewOrchDialog from '$lib/components/NewOrchDialog.svelte';
  import { coreStore } from '$lib/stores/core.svelte';
  import { pendingOrchStore } from '$lib/stores/pendingOrch.svelte';

  interface Props {
    newOrchOpen: boolean;
    newOrchBranch?: string | null;
    addProjectOpen: boolean;
    paletteOpen: boolean;
    onOpenAddProject: () => void;
    onCloseNewOrch: () => void;
    onCloseAddProject: () => void;
    onClosePalette: () => void;
  }

  let {
    newOrchOpen,
    newOrchBranch = null,
    addProjectOpen,
    paletteOpen,
    onOpenAddProject,
    onCloseNewOrch,
    onCloseAddProject,
    onClosePalette
  }: Props = $props();
</script>

<NewOrchDialog
  open={newOrchOpen}
  project={coreStore.activeProject}
  projects={coreStore.model.projects}
  orchestrators={coreStore.model.orchestrators}
  agents={coreStore.model.agents}
  initialBranch={newOrchBranch}
  onClose={onCloseNewOrch}
  {onOpenAddProject}
  onOpenAgentsPage={() => {
    onCloseNewOrch();
    coreStore.setPage('agents');
  }}
  onAddProject={(path, name) => coreStore.addProject(path, name)}
  onCreate={(projectId, agent, title, opts) =>
    coreStore.createOrchestrator(projectId, agent, title, opts)}
  onStartPending={(input) => pendingOrchStore.startPending(input)}
/>

<AddProjectDialog
  open={addProjectOpen}
  onClose={onCloseAddProject}
  onAdd={(path, name) => coreStore.addProject(path, name)}
  onClone={(url, parentDir, name) => coreStore.cloneProject(url, parentDir, name)}
  onCreate={(parentDir, name) => coreStore.createProject(parentDir, name)}
/>

<JumpPalette open={paletteOpen} onClose={onClosePalette} />
