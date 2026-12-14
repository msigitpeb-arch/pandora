<script lang="ts">
  import { X } from '@lucide/svelte';
  import NewOrchFormBody from '$lib/components/NewOrchFormBody.svelte';
  import type { CreateOrchOptions } from '$lib/stores/coreActions';
  import type { AgentInfo, Orchestrator, ProjectInfo } from '$lib/stores/coreLogic';
  import { NewOrchDialogState } from '$lib/stores/newOrchDialog.svelte';
  import { isDialogBackdropClick, isSubmitShortcut } from '$lib/stores/newOrchLogic';
  import type { PendingOrchInput } from '$lib/stores/pendingOrchLogic';

  interface Props {
    open: boolean;
    project: ProjectInfo | null;
    projects: ProjectInfo[];
    orchestrators: Orchestrator[];
    agents: AgentInfo[];
    initialBranch?: string | null;
    onClose: () => void;
    onOpenAgentsPage?: () => void;
    onOpenAddProject?: () => void;
    onAddProject: (path: string, name?: string) => Promise<ProjectInfo>;
    onCreate: (
      projectId: number,
      agent: string,
      title: string,
      opts: CreateOrchOptions
    ) => Promise<unknown>;
    onStartPending?: (input: PendingOrchInput) => void;
  }

  let {
    open,
    project,
    projects,
    orchestrators,
    agents,
    initialBranch = null,
    onClose,
    onOpenAgentsPage,
    onOpenAddProject,
    onAddProject,
    onCreate,
    onStartPending
  }: Props = $props();

  let dialogEl: HTMLDialogElement | undefined = $state();
  const form = new NewOrchDialogState(() => ({
    project,
    projects,
    orchestrators,
    agents,
    initialBranch,
    onClose,
    onAddProject,
    onCreate,
    onStartPending
  }));

  $effect(() => {
    if (!dialogEl) return;
    if (open && !dialogEl.open) {
      void form.initDialogState();
      dialogEl.showModal();
    } else if (!open && dialogEl.open) {
      dialogEl.close();
    }
  });

  $effect(() => {
    if (open) form.ensureFallbackProject();
  });

  function onBackdrop(e: MouseEvent) {
    if (dialogEl && isDialogBackdropClick(dialogEl, e)) onClose();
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
    if (isSubmitShortcut(e) && !form.submitDisabled) {
      e.preventDefault();
      void form.runSubmit();
    }
  }}
>
  <form
    class="pandora-form"
    onsubmit={(e) => {
      e.preventDefault();
      void form.runSubmit();
    }}
  >
    <div class="pandora-modal-head">
      <h2 id="pandora-new-ws-title">Buat workspace</h2>
      <button type="button" class="pandora-modal-close" aria-label="Tutup dialog" onclick={onClose}>
        <X size={16} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </div>

    <NewOrchFormBody
      {projects}
      {agents}
      selectedProjectValue={form.selectedProjectValue}
      branches={form.branches}
      selectedBranch={form.selectedBranch}
      loadingBranches={form.loadingBranches}
      hasProject={form.hasProject}
      selectedAgent={form.selectedAgent}
      openIn={form.openIn}
      model={form.model}
      effort={form.effort}
      branchPreview={form.branchPreview}
      error={form.error}
      busy={form.busy}
      hasFailed={form.hasFailed}
      submitDisabled={form.submitDisabled}
      disabledReason={form.disabledReason}
      createMore={form.createMore}
      onSelectProject={(val) => {
        form.selectedProjectValue = val;
        void form.loadBranchesFor(val);
      }}
      {onOpenAddProject}
      onSelectBranch={(val) => (form.selectedBranch = val)}
      onChangeTitle={(val) => (form.title = val)}
      onSelectAgent={(id) => {
        form.selectedAgent = id;
        void form.syncAgentDefaults(id);
      }}
      onSelectOpenIn={(mode) => (form.openIn = mode)}
      onSelectModel={(val) => (form.model = val)}
      onSelectEffort={(val) => (form.effort = val)}
      onToggleCreateMore={() => (form.createMore = !form.createMore)}
      {onOpenAgentsPage}
      {onClose}
    />
  </form>
</dialog>
