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
  buildCreateOrchOptions,
  loadProjectBranches,
  pickInitialProjectValue,
  resolveInitialAgent,
  submitExistingOrch
} from '$lib/stores/newOrchLogic';
import type { PendingOrchInput } from '$lib/stores/pendingOrchLogic';
import {
  AGENT_DISPLAY_NAMES,
  nextOrchNumber,
  slugifyBranchPreview
} from '$lib/stores/sidebarLogic';

export interface NewOrchDialogHost {
  project: ProjectInfo | null;
  projects: ProjectInfo[];
  orchestrators: Orchestrator[];
  agents: AgentInfo[];
  initialBranch: string | null;
  onClose: () => void;
  onAddProject: (path: string, name?: string) => Promise<ProjectInfo>;
  onCreate: (
    projectId: number,
    agent: string,
    title: string,
    opts: CreateOrchOptions
  ) => Promise<unknown>;
  onStartPending?: (input: PendingOrchInput) => void;
}

export class NewOrchDialogState {
  selectedProjectValue = $state('');
  branches = $state<string[]>([]);
  selectedBranch = $state('');
  loadingBranches = $state(false);
  title = $state('');
  placeholderName = $state(generateWorkspaceName());
  selectedAgent = $state('claude');
  openIn = $state<'chat' | 'terminal'>('terminal');
  model = $state('');
  effort = $state('');
  createMore = $state(false);
  busy = $state(false);
  error = $state('');
  hasFailed = $state(false);

  constructor(private getHost: () => NewOrchDialogHost) {}

  get hasProject(): boolean {
    const { projects } = this.getHost();
    return (
      Boolean(this.selectedProjectValue) &&
      projects.some((p) => String(p.id) === this.selectedProjectValue)
    );
  }

  get effectiveTitle(): string {
    return this.title.trim() || this.placeholderName;
  }

  get branchPreview(): string {
    const { orchestrators } = this.getHost();
    const num = this.hasProject
      ? nextOrchNumber(orchestrators, Number(this.selectedProjectValue))
      : 1;
    return slugifyBranchPreview(this.effectiveTitle, num);
  }

  get submitDisabled(): boolean {
    return this.busy || !this.hasProject;
  }

  get disabledReason(): string {
    return !this.hasProject ? 'Pilih project dulu' : '';
  }

  async syncAgentDefaults(agentId: string) {
    this.model = '';
    this.effort = '';
    const savedOpenIn = await loadAgentOpenInSetting(agentId);
    this.openIn = resolveDefaultOpenIn(
      this.getHost().agents.find((a) => a.id === agentId),
      savedOpenIn
    );
  }

  async loadBranchesFor(val: string, preferredBranch?: string | null) {
    this.loadingBranches = Boolean(val);
    const res = await loadProjectBranches(val, this.getHost().projects);
    this.branches = res.branches;
    this.selectedBranch =
      preferredBranch && res.branches.includes(preferredBranch) ? preferredBranch : res.current;
    this.loadingBranches = false;
  }

  async initDialogState() {
    const { project, projects, agents, initialBranch } = this.getHost();
    this.title = '';
    this.placeholderName = generateWorkspaceName();
    this.error = '';
    this.hasFailed = false;
    this.selectedProjectValue = pickInitialProjectValue(project, projects);
    void this.loadBranchesFor(this.selectedProjectValue, initialBranch);
    const [defAgent, lastAgent] = await Promise.all([
      loadDefaultAgentSetting(),
      loadLastAgentSetting()
    ]);
    this.selectedAgent = resolveInitialAgent(
      agents,
      defAgent,
      lastAgent,
      Object.keys(AGENT_DISPLAY_NAMES)
    );
    await this.syncAgentDefaults(this.selectedAgent);
  }

  ensureFallbackProject() {
    const { projects } = this.getHost();
    if (this.hasProject || projects.length === 0) return;
    const next = String(projects[projects.length - 1].id);
    this.selectedProjectValue = next;
    void this.loadBranchesFor(next);
  }

  async runSubmit() {
    if (this.submitDisabled) return;
    const host = this.getHost();
    const createOpts = buildCreateOrchOptions(
      this.selectedBranch,
      this.openIn,
      this.model,
      this.effort,
      this.title
    );

    if (!this.createMore && host.onStartPending) {
      void saveLastAgentSetting(this.selectedAgent);
      host.onClose();
      host.onStartPending({
        projectId: Number(this.selectedProjectValue),
        agent: this.selectedAgent,
        title: this.effectiveTitle,
        opts: createOpts
      });
      return;
    }

    await this.submitCreateMore(host);
  }

  private async submitCreateMore(host: NewOrchDialogHost) {
    this.busy = true;
    this.error = '';
    try {
      const deps = {
        onAddProject: host.onAddProject,
        saveLastAgent: saveLastAgentSetting,
        onCreate: host.onCreate
      };
      this.selectedProjectValue = String(await submitExistingOrch(this, deps));
      this.title = '';
      this.placeholderName = generateWorkspaceName();
    } catch (err) {
      this.hasFailed = true;
      this.error = err instanceof Error ? err.message : String(err);
    } finally {
      this.busy = false;
    }
  }
}
