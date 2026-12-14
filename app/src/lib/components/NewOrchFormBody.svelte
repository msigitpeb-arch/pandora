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
    newPath: string;
    newName: string;
    branches: string[];
    selectedBranch: string;
    loadingBranches: boolean;
    isNewProject: boolean;
    title: string;
    placeholderName: string;
    selectedAgent: string;
    openIn: 'chat' | 'terminal';
    model: string;
    effort: string;
    branchPreview: string;
    error: string;
    busy: boolean;
    hasFailed: boolean;
    submitDisabled: boolean;
    createMore: boolean;
    onSelectProject: (val: string) => void;
    onChangeNewPath: (val: string) => void;
    onChangeNewName: (val: string) => void;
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
    newPath,
    newName,
    branches,
    selectedBranch,
    loadingBranches,
    isNewProject,
    title,
    placeholderName,
    selectedAgent,
    openIn,
    model,
    effort,
    branchPreview,
    error,
    busy,
    hasFailed,
    submitDisabled,
    createMore,
    onSelectProject,
    onChangeNewPath,
    onChangeNewName,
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

<ProjectPicker
  {projects}
  {selectedProjectValue}
  {newPath}
  {newName}
  {onSelectProject}
  {onChangeNewPath}
  {onChangeNewName}
/>

<NewOrchCreateFrom
  {branches}
  {selectedBranch}
  {loadingBranches}
  disabled={isNewProject}
  {title}
  {placeholderName}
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
  {createMore}
  {onToggleCreateMore}
  {onClose}
/>
