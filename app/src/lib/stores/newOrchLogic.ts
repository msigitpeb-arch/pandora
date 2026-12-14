import { fetchBranchOptions, type CreateOrchOptions } from '$lib/stores/coreActions';
import type { AgentInfo, ProjectInfo } from '$lib/stores/coreLogic';

export async function loadProjectBranches(
  val: string,
  projects: ProjectInfo[]
): Promise<{ branches: string[]; current: string }> {
  if (!val || val === '__new__') return { branches: [], current: '' };
  const id = Number(val);
  const fallback = projects.find((p) => p.id === id)?.branch ?? 'main';
  return fetchBranchOptions(id, fallback);
}

export function isDialogBackdropClick(dialogEl: HTMLDialogElement, e: MouseEvent): boolean {
  if (e.target !== dialogEl) return false;
  const r = dialogEl.getBoundingClientRect();
  return e.clientY < r.top || e.clientY > r.bottom || e.clientX < r.left || e.clientX > r.right;
}

export function pickInitialProjectValue(
  project: ProjectInfo | null,
  projects: ProjectInfo[]
): string {
  if (project) return String(project.id);
  if (projects[0]) return String(projects[0].id);
  return '';
}

export function resolveInitialAgent(
  agents: AgentInfo[],
  defaultAgent: string | null,
  lastAgent: string | null,
  fallbackIds: string[]
): string {
  const validIds = agents.length > 0 ? agents.map((a) => a.id) : fallbackIds;
  if (defaultAgent && validIds.includes(defaultAgent)) return defaultAgent;
  if (lastAgent && validIds.includes(lastAgent)) return lastAgent;
  return validIds[0] ?? 'claude';
}

export interface SmartSuggestion {
  kind: 'branch' | 'create';
  value: string;
  label: string;
}

export function buildSmartSuggestions(query: string, branches: string[]): SmartSuggestion[] {
  const q = query.trim();
  if (!q) return [];
  const lower = q.toLowerCase();
  const matched: SmartSuggestion[] = branches
    .filter((b) => b.toLowerCase().includes(lower))
    .slice(0, 6)
    .map((b) => ({ kind: 'branch', value: b, label: b }));
  matched.push({ kind: 'create', value: q, label: `Buat branch baru ${q}` });
  return matched;
}

export interface SubmitNewOrchInput {
  isNewProject: boolean;
  newPath: string;
  newName: string;
  selectedProjectValue: string;
  selectedBranch: string;
  selectedAgent: string;
  effectiveTitle: string;
  titleAuto?: boolean;
  openIn: 'chat' | 'terminal';
  model: string;
  effort: string;
}

export interface SubmitNewOrchDeps {
  onAddProject: (path: string, name?: string) => Promise<ProjectInfo>;
  saveLastAgent: (agent: string) => Promise<void>;
  onCreate: (
    projectId: number,
    agent: string,
    title: string,
    opts: CreateOrchOptions
  ) => Promise<unknown>;
}

export function isSubmitShortcut(e: { ctrlKey: boolean; metaKey: boolean; key: string }): boolean {
  return (e.ctrlKey || e.metaKey) && e.key === 'Enter';
}

export function buildCreateOrchOptions(
  selectedBranch: string,
  openIn: 'chat' | 'terminal',
  model: string,
  effort: string,
  title: string
): CreateOrchOptions {
  return {
    base: selectedBranch || undefined,
    openIn,
    model: model || undefined,
    effort: effort || undefined,
    titleAuto: !title.trim()
  };
}

export function submitExistingOrch(
  input: {
    selectedProjectValue: string;
    selectedBranch: string;
    selectedAgent: string;
    effectiveTitle: string;
    title: string;
    openIn: 'chat' | 'terminal';
    model: string;
    effort: string;
  },
  deps: SubmitNewOrchDeps
): Promise<number> {
  return submitNewOrch(
    {
      isNewProject: false,
      newPath: '',
      newName: '',
      selectedProjectValue: input.selectedProjectValue,
      selectedBranch: input.selectedBranch,
      selectedAgent: input.selectedAgent,
      effectiveTitle: input.effectiveTitle,
      titleAuto: !input.title.trim(),
      openIn: input.openIn,
      model: input.model,
      effort: input.effort
    },
    deps
  );
}

export async function submitNewOrch(
  input: SubmitNewOrchInput,
  deps: SubmitNewOrchDeps
): Promise<number> {
  let targetProjectId: number;
  let baseBranch: string | undefined = input.selectedBranch || undefined;
  if (input.isNewProject) {
    const added = await deps.onAddProject(input.newPath.trim(), input.newName.trim() || undefined);
    targetProjectId = added.id;
    baseBranch = undefined;
  } else {
    targetProjectId = Number(input.selectedProjectValue);
  }
  await deps.saveLastAgent(input.selectedAgent);
  const createOpts: CreateOrchOptions = {
    base: baseBranch,
    openIn: input.openIn,
    model: input.model || undefined,
    effort: input.effort || undefined
  };
  if (input.titleAuto) createOpts.titleAuto = true;
  await deps.onCreate(targetProjectId, input.selectedAgent, input.effectiveTitle, createOpts);
  return targetProjectId;
}
