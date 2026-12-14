import * as ipc from '$lib/ipc/client';
import type { DiscoveredWorktreeGroup, ProjectChangedEventData } from '$lib/ipc/types';
import * as actions from './coreActions';
import type { ProjectInfo } from './coreLogic';
import type { ShowDiscoveredSetting } from './discoveredWorktreesLogic';

export interface ProjectStoreTarget {
  activeProjectId: number | null;
  activeOrchId: number | null;
  activeWorkerId: number | null;
  discoveredByProject: Record<number, DiscoveredWorktreeGroup[]>;
  showDiscoveredByProject: Record<number, ShowDiscoveredSetting>;
  refreshSnapshot: () => Promise<void>;
  selectProject: (projectId: number) => void;
}

export async function runProjectAdd(
  target: ProjectStoreTarget,
  run: () => Promise<ProjectInfo>
): Promise<ProjectInfo> {
  const project = await run();
  await target.refreshSnapshot();
  target.selectProject(project.id);
  void loadDiscoveredForProject(target, project.id, true);
  return project;
}

export async function runProjectRemove(
  target: ProjectStoreTarget,
  projectId: number
): Promise<void> {
  await actions.removeProject(projectId);
  if (target.activeProjectId === projectId) {
    target.activeProjectId = null;
    target.activeOrchId = null;
    target.activeWorkerId = null;
  }
  await target.refreshSnapshot();
}

export async function handleProjectChangedEvent(
  target: ProjectStoreTarget,
  event: ProjectChangedEventData
): Promise<void> {
  if (event.change === 'removed' && target.activeProjectId === event.project_id) {
    target.activeProjectId = null;
    target.activeOrchId = null;
    target.activeWorkerId = null;
  }
  await target.refreshSnapshot();
  if (event.change === 'added') {
    void loadDiscoveredForProject(target, event.project_id, true);
  }
}

export async function loadDiscoveredForProject(
  target: ProjectStoreTarget,
  projectId: number,
  force = false,
  rethrow = false
): Promise<void> {
  if (!ipc.hasTauriRuntime()) return;
  if (!force && projectId in target.discoveredByProject) return;
  const setting = await actions.loadShowDiscoveredSetting(projectId);
  target.showDiscoveredByProject = { ...target.showDiscoveredByProject, [projectId]: setting };
  if (setting === 'hidden' && !force) {
    target.discoveredByProject = { ...target.discoveredByProject, [projectId]: [] };
    return;
  }
  try {
    const res = await actions.loadDiscoveredWorktrees(projectId);
    target.discoveredByProject = { ...target.discoveredByProject, [projectId]: res.groups };
  } catch (err) {
    target.discoveredByProject = { ...target.discoveredByProject, [projectId]: [] };
    if (rethrow) throw err;
  }
}

export async function updateShowDiscovered(
  target: ProjectStoreTarget,
  projectId: number,
  value: 'hidden' | 'shown'
): Promise<void> {
  await actions.saveShowDiscoveredSetting(projectId, value);
  target.showDiscoveredByProject = { ...target.showDiscoveredByProject, [projectId]: value };
  if (value === 'shown') await loadDiscoveredForProject(target, projectId, true, true);
}
