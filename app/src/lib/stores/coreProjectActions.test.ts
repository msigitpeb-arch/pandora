import { describe, expect, it, vi } from 'vitest';
import { handleProjectChangedEvent, type ProjectStoreTarget } from './coreProjectActions';

function makeTarget(activeProjectId: number | null): {
  target: ProjectStoreTarget;
  refreshSnapshot: ReturnType<typeof vi.fn<() => Promise<void>>>;
} {
  const refreshSnapshot = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
  const target: ProjectStoreTarget = {
    activeProjectId,
    activeOrchId: activeProjectId != null ? 10 : null,
    activeWorkerId: activeProjectId != null ? 20 : null,
    discoveredByProject: {},
    showDiscoveredByProject: {},
    refreshSnapshot,
    selectProject: vi.fn()
  };
  return { target, refreshSnapshot };
}

describe('handleProjectChangedEvent', () => {
  it('reloads snapshot when a project is added', async () => {
    const { target, refreshSnapshot } = makeTarget(1);
    await handleProjectChangedEvent(target, { project_id: 2, change: 'added' });
    expect(refreshSnapshot).toHaveBeenCalledTimes(1);
    expect(target.activeProjectId).toBe(1);
  });

  it('clears active selection when the active project is removed', async () => {
    const { target, refreshSnapshot } = makeTarget(3);
    await handleProjectChangedEvent(target, { project_id: 3, change: 'removed' });
    expect(target.activeProjectId).toBeNull();
    expect(target.activeOrchId).toBeNull();
    expect(target.activeWorkerId).toBeNull();
    expect(refreshSnapshot).toHaveBeenCalledTimes(1);
  });

  it('preserves active selection when another project is removed', async () => {
    const { target, refreshSnapshot } = makeTarget(3);
    await handleProjectChangedEvent(target, { project_id: 4, change: 'removed' });
    expect(target.activeProjectId).toBe(3);
    expect(refreshSnapshot).toHaveBeenCalledTimes(1);
  });
});
