<script lang="ts">
  import ProjectPicker from '$lib/components/ProjectPicker.svelte';
  import { fetchBranchOptions } from '$lib/stores/coreActions';
  import type { AgentInfo, Orchestrator, ProjectInfo } from '$lib/stores/coreLogic';
  import { loadLastAgentSetting, saveLastAgentSetting } from '$lib/stores/corePrefs';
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
    onCreate: (projectId: number, agent: string, title: string, base?: string) => Promise<unknown>;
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
  let selectedAgent = $state('claude');
  let busy = $state(false);
  let error = $state('');
  let hasFailed = $state(false);

  const isNewProject = $derived(selectedProjectValue === '__new__');
  const agentOptions = $derived(
    agents.length > 0
      ? agents.map((a) => ({ id: a.id, label: a.name }))
      : Object.entries(AGENT_DISPLAY_NAMES).map(([id, label]) => ({ id, label }))
  );
  const branchPreview = $derived(
    slugifyBranchPreview(
      title,
      isNewProject ? 1 : nextOrchNumber(orchestrators, Number(selectedProjectValue))
    )
  );
  const submitDisabled = $derived(busy || !title.trim() || (isNewProject && !newPath.trim()));

  async function loadBranchesFor(val: string) {
    if (val === '__new__') {
      branches = [];
      selectedBranch = '';
      return;
    }
    const id = Number(val);
    const fallback = projects.find((p) => p.id === id)?.branch ?? 'main';
    loadingBranches = true;
    const res = await fetchBranchOptions(id, fallback);
    branches = res.branches;
    selectedBranch = res.current;
    loadingBranches = false;
  }

  async function initDialogState() {
    title = '';
    newPath = '';
    newName = '';
    error = '';
    hasFailed = false;
    selectedProjectValue = project
      ? String(project.id)
      : projects[0]
        ? String(projects[0].id)
        : '__new__';
    void loadBranchesFor(selectedProjectValue);
    const saved = await loadLastAgentSetting();
    if (saved && agentOptions.some((a) => a.id === saved)) selectedAgent = saved;
    else if (!agentOptions.some((a) => a.id === selectedAgent)) {
      selectedAgent = agentOptions[0]?.id ?? 'claude';
    }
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
    if (e.target !== dialogEl || !dialogEl) return;
    const r = dialogEl.getBoundingClientRect();
    if (e.clientY < r.top || e.clientY > r.bottom || e.clientX < r.left || e.clientX > r.right)
      onClose();
  }

  async function runSubmit() {
    const cleanTitle = title.trim();
    if (!cleanTitle || (isNewProject && !newPath.trim())) return;
    busy = true;
    error = '';
    try {
      let targetProjectId: number;
      let baseBranch: string | undefined = selectedBranch || undefined;
      if (isNewProject) {
        const added = await onAddProject(newPath.trim(), newName.trim() || undefined);
        selectedProjectValue = String(added.id);
        targetProjectId = added.id;
        baseBranch = undefined;
      } else {
        targetProjectId = Number(selectedProjectValue);
      }
      await saveLastAgentSetting(selectedAgent);
      await onCreate(targetProjectId, selectedAgent, cleanTitle, baseBranch);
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
      <label for="new-ws-title">Nama</label>
      <input
        id="new-ws-title"
        bind:value={title}
        placeholder="Mis. Fitur scraping"
        autocomplete="off"
      />
    </div>
    <div class="pandora-field">
      <label for="new-ws-agent">Agent</label>
      <select id="new-ws-agent" bind:value={selectedAgent}>
        {#each agentOptions as opt (opt.id)}<option value={opt.id}>{opt.label}</option>{/each}
      </select>
    </div>
    <details class="advanced">
      <summary>Advanced</summary>
      <p class="adv-preview">Branch baru: <span class="meta-mono">{branchPreview}</span></p>
    </details>
    {#if error}<p class="pandora-err" role="alert">{error}</p>{/if}
    <div class="pandora-modal-actions">
      <button type="button" class="pandora-btn-sec" onclick={onClose}>Batal</button>
      <button type="submit" class="pandora-btn-pri" disabled={submitDisabled}>
        {busy ? 'Membuat…' : hasFailed ? 'Coba lagi' : 'Buat workspace'}
      </button>
    </div>
  </form>
</dialog>

<style>
  .advanced {
    border-top: 1px solid var(--line);
    padding-top: 10px;
    font-size: 13px;
    color: var(--muted);
  }
  .advanced summary {
    cursor: pointer;
    user-select: none;
  }
  .advanced summary:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
    box-shadow: var(--focus-ring);
    border-radius: 4px;
  }
  .adv-preview {
    margin: 8px 0 0;
  }
  .meta-mono {
    font-family: var(--font-mono);
    font-size: 12.5px;
    color: var(--text);
  }
</style>
