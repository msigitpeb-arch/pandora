import type { DiscoveredWorktree, DiscoveredWorktreeGroup } from '$lib/ipc/types';

export type ShowDiscoveredSetting = 'hidden' | 'shown' | null;

export interface DiscoveredGroupSummary {
  root: string;
  count: number;
  branches: string[];
}

export interface DiscoveredBannerSummary {
  total: number;
  groups: DiscoveredGroupSummary[];
  items: DiscoveredWorktree[];
}

export function parseShowDiscoveredSetting(value: unknown): ShowDiscoveredSetting {
  if (value === 'hidden' || value === 'shown') return value;
  return null;
}

export function summarizeDiscoveredWorktrees(
  groups: DiscoveredWorktreeGroup[]
): DiscoveredBannerSummary {
  const summaries: DiscoveredGroupSummary[] = [];
  const items: DiscoveredWorktree[] = [];
  let total = 0;

  for (const g of groups) {
    if (g.worktrees.length === 0) continue;
    const branches = g.worktrees.map((w) => w.branch);
    summaries.push({
      root: g.root,
      count: g.worktrees.length,
      branches
    });
    items.push(...g.worktrees);
    total += g.worktrees.length;
  }

  return { total, groups: summaries, items };
}

export function shouldShowDiscoveredBanner(setting: ShowDiscoveredSetting, total: number): boolean {
  return setting === null && total > 0;
}

export function shouldShowDiscoveredRows(setting: ShowDiscoveredSetting, total: number): boolean {
  return setting === 'shown' && total > 0;
}

export const MAX_VISIBLE_DISCOVERED_GROUPS = 5;

export interface DiscoveredGroupSlice {
  visible: DiscoveredGroupSummary[];
  hiddenCount: number;
}

export function sliceDiscoveredGroups(
  groups: DiscoveredGroupSummary[],
  showAll: boolean,
  limit = MAX_VISIBLE_DISCOVERED_GROUPS
): DiscoveredGroupSlice {
  if (showAll || groups.length <= limit) {
    return { visible: groups, hiddenCount: 0 };
  }
  return {
    visible: groups.slice(0, limit),
    hiddenCount: groups.length - limit
  };
}

export function formatDiscoveredBannerLabel(
  total: number,
  showDiscovered: ShowDiscoveredSetting
): string {
  return showDiscovered === 'shown'
    ? `${total} worktree ditampilkan`
    : `${total} worktree disembunyikan`;
}
