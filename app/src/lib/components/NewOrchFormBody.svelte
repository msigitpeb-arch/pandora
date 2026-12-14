<script lang="ts">
  import NewOrchAgentSelect from '$lib/components/NewOrchAgentSelect.svelte';
  import NewOrchCreateFrom from '$lib/components/NewOrchCreateFrom.svelte';
  import NewOrchFooter from '$lib/components/NewOrchFooter.svelte';
  import ProjectPicker from '$lib/components/ProjectPicker.svelte';
  import type { AgentInfo, ProjectInfo } from '$lib/stores/coreLogic';

  interface Props {
    projects: ProjectInfo[];
    agents: AgentInfo[];
    selectedProjectValue: string;
    branches: string[];
    selectedBranch: string;
    loadingBranches: boolean;
    hasProject: boolean;
    selectedAgent: string;
    openIn: 'chat' | 'terminal';
    model: string;
    effort: string;
    branchPreview: string;
    error: string;
    busy: boolean;
    hasFailed: boolean;
    submitDisabled: boolean;
    disabledReason: string;
    createMore: boolean;
    onSelectProject: (val: string) => void;
    onOpenAddProject?: () => void;
    onSelectBranch: (val: string) => void;
    onChangeTitle: (val: string) => void;
    onSelectAgent: (id: string) => void;
    onSelectOpenIn: (mode: 'chat' | 'terminal') => void;
    onSelectModel: (val: string) => void;
    onSelectEffort: (val: string) => void;
    onToggleCreateMore: () => void;
    onOpenAgentsPage?: () => void;
    onClose: () => void;
  }

  let {
    projects,
    agents,
    selectedProjectValue,
    branches,
    selectedBranch,
    loadingBranches,
    hasProject,
    selectedAgent,
    openIn,
    model,
    effort,
    branchPreview,
    error,
    busy,
    hasFailed,
    submitDisabled,
    disabledReason,
    createMore,
    onSelectProject,
    onOpenAddProject,
    onSelectBranch,
    onChangeTitle,
    onSelectAgent,
    onSelectOpenIn,
    onSelectModel,
    onSelectEffort,
    onToggleCreateMore,
    onOpenAgentsPage,
    onClose
  }: Props = $props();
</script>

<ProjectPicker {projects} {selectedProjectValue} {onSelectProject} {onOpenAddProject} />

<NewOrchCreateFrom
  {branches}
  {selectedBranch}
  {loadingBranches}
  disabled={!hasProject}
  {onSelectBranch}
  {onChangeTitle}
/>

<NewOrchAgentSelect
  {agents}
  {selectedAgent}
  {openIn}
  {model}
  {effort}
  {onSelectAgent}
  {onSelectOpenIn}
  {onSelectModel}
  {onSelectEffort}
  {onOpenAgentsPage}
/>

<NewOrchFooter
  {branchPreview}
  {error}
  {busy}
  {hasFailed}
  {submitDisabled}
  {disabledReason}
  {createMore}
  {onToggleCreateMore}
  {onClose}
/>
