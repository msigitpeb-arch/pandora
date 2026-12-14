<script lang="ts">
  import NewOrchAgentFields from '$lib/components/NewOrchAgentFields.svelte';
  import NewOrchFooter from '$lib/components/NewOrchFooter.svelte';
  import ProjectPicker from '$lib/components/ProjectPicker.svelte';
  import type { CreateOrchOptions } from '$lib/stores/coreActions';
  import type { AgentInfo, Orchestrator, ProjectInfo } from '$lib/stores/coreLogic';
  import {
    loadAgentOpenInSetting,
    loadDefaultAgentSetting,
    loadLastAgentSetting,
    saveLastAgentSetting
  } from '$lib/stores/corePrefs';
  import { generateWorkspaceName, resolveDefaultOpenIn } from '$lib/stores/nameLogic';
  import {
    isDialogBackdropClick,
    loadProjectBranches,
    pickInitialProjectValue,
    resolveInitialAgent,
    submitNewOrch
  } from '$lib/stores/newOrchLogic';
  import {
    AGENT_DISPLAY_NAMES,
    nextOrchNumber,
    slugifyBranchPreview
  } from '$lib/stores/sidebarLogic';

  interface Props {
    open: boolean;
    project: ProjectInfo | null;
    projects: ProjectInfo[];
    orchestrators: Orchestrator[];
    agents: AgentInfo[];
    onClose: () => void;
    onAddProject: (path: string, name?: string) => Promise<ProjectInfo>;
    onCreate: (
      projectId: number,
      agent: string,
      title: string,
      opts: CreateOrchOptions
    ) => Promise<unknown>;
  }

  let { open, project, projects, orchestrators, agents, onClose, onAddProject, onCreate }: Props =
    $props();
  let dialogEl: HTMLDialogElement | undefined = $state();
  let selectedProjectValue = $state('__new__');
  let newPath = $state('');
  let newName = $state('');
  let branches = $state<string[]>([]);
  let selectedBranch = $state('');
  let loadingBranches = $state(false);
  let title = $state('');
  let placeholderName = $state(generateWorkspaceName());
  let selectedAgent = $state('claude');
  let openIn = $state<'chat' | 'terminal'>('terminal');
  let model = $state('');
  let effort = $state('');
  let busy = $state(false);
  let error = $state('');
  let hasFailed = $state(false);

  const isNewProject = $derived(selectedProjectValue === '__new__');
  const effectiveTitle = $derived(title.trim() || placeholderName);
  const branchPreview = $derived(
    slugifyBranchPreview(
      effectiveTitle,
      isNewProject ? 1 : nextOrchNumber(orchestrators, Number(selectedProjectValue))
    )
  );
  const submitDisabled = $derived(busy || (isNewProject && !newPath.trim()));

  async function syncAgentDefaults(agentId: string) {
    model = '';
    effort = '';
    const savedOpenIn = await loadAgentOpenInSetting(agentId);
    openIn = resolveDefaultOpenIn(
      agents.find((a) => a.id === agentId),
      savedOpenIn
    );
  }

  async function loadBranchesFor(val: string) {
    loadingBranches = val !== '__new__';
    const res = await loadProjectBranches(val, projects);
    branches = res.branches;
    selectedBranch = res.current;
    loadingBranches = false;
  }

  async function initDialogState() {
    title = '';
    placeholderName = generateWorkspaceName();
    newPath = '';
    newName = '';
    error = '';
    hasFailed = false;
    selectedProjectValue = pickInitialProjectValue(project, projects);
    void loadBranchesFor(selectedProjectValue);
    const [defAgent, lastAgent] = await Promise.all([
      loadDefaultAgentSetting(),
      loadLastAgentSetting()
    ]);
    selectedAgent = resolveInitialAgent(
      agents,
      defAgent,
      lastAgent,
      Object.keys(AGENT_DISPLAY_NAMES)
    );
    await syncAgentDefaults(selectedAgent);
  }

  $effect(() => {
    if (!dialogEl) return;
    if (open && !dialogEl.open) {
      void initDialogState();
      dialogEl.showModal();
    } else if (!open && dialogEl.open) {
      dialogEl.close();
    }
  });

  function onBackdrop(e: MouseEvent) {
    if (dialogEl && isDialogBackdropClick(dialogEl, e)) onClose();
  }

  async function runSubmit() {
    if (isNewProject && !newPath.trim()) return;
    busy = true;
    error = '';
    try {
      const opts = {
        isNewProject,
        newPath,
        newName,
        selectedProjectValue,
        selectedBranch,
        selectedAgent,
        effectiveTitle,
        openIn,
        model,
        effort
      };
      const deps = { onAddProject, saveLastAgent: saveLastAgentSetting, onCreate };
      selectedProjectValue = String(await submitNewOrch(opts, deps));
      onClose();
    } catch (err) {
      hasFailed = true;
      error = err instanceof Error ? err.message : String(err);
    } finally {
      busy = false;
    }
  }
</script>

<dialog
  bind:this={dialogEl}
  class="pandora-modal"
  closedby="any"
  aria-labelledby="pandora-new-ws-title"
  onclose={onClose}
  onclick={onBackdrop}
  onkeydown={(e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !submitDisabled) {
      e.preventDefault();
      void runSubmit();
    }
  }}
>
  <form
    class="pandora-form"
    onsubmit={(e) => {
      e.preventDefault();
      void runSubmit();
    }}
  >
    <div class="pandora-modal-head">
      <h2 id="pandora-new-ws-title">Workspace baru</h2>
      <button type="button" class="pandora-modal-close" aria-label="Tutup dialog" onclick={onClose}
        >×</button
      >
    </div>
    <ProjectPicker
      {projects}
      {selectedProjectValue}
      {newPath}
      {newName}
      {branches}
      {selectedBranch}
      {loadingBranches}
      onSelectProject={(val) => {
        selectedProjectValue = val;
        void loadBranchesFor(val);
      }}
      onChangeNewPath={(val) => (newPath = val)}
      onChangeNewName={(val) => (newName = val)}
      onSelectBranch={(val) => (selectedBranch = val)}
    />
    <div class="pandora-field">
      <label for="new-ws-title">Nama (opsional)</label>
      <input
        id="new-ws-title"
        bind:value={title}
        placeholder={placeholderName}
        autocomplete="off"
      />
    </div>
    <NewOrchAgentFields
      {agents}
      {selectedAgent}
      {openIn}
      {model}
      {effort}
      onSelectAgent={(id) => {
        selectedAgent = id;
        void syncAgentDefaults(id);
      }}
      onSelectOpenIn={(mode) => (openIn = mode)}
      onSelectModel={(val) => (model = val)}
      onSelectEffort={(val) => (effort = val)}
    />
    <NewOrchFooter {branchPreview} {error} {busy} {hasFailed} {submitDisabled} {onClose} />
  </form>
</dialog>
