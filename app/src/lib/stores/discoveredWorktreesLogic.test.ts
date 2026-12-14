import { describe, expect, it } from 'vitest';
import {
  formatDiscoveredBannerLabel,
  parseShowDiscoveredSetting,
  shouldShowDiscoveredBanner,
  shouldShowDiscoveredRows,
  sliceDiscoveredGroups,
  summarizeDiscoveredWorktrees
} from './discoveredWorktreesLogic';

describe('discoveredWorktreesLogic', () => {
  it('summarizes groups and total count', () => {
    const summary = summarizeDiscoveredWorktrees([
      {
        root: 'D:\\repo-wt',
        worktrees: [
          { path: 'D:\\repo-wt\\feat-a', branch: 'feat-a' },
          { path: 'D:\\repo-wt\\fix-b', branch: 'fix-b' }
        ]
      },
      {
        root: 'D:\\empty',
        worktrees: []
      },
      {
        root: 'D:\\other',
        worktrees: [{ path: 'D:\\other\\chore-c', branch: 'chore-c' }]
      }
    ]);

    expect(summary.total).toBe(3);
    expect(summary.groups).toHaveLength(2);
    expect(summary.groups[0]).toEqual({
      root: 'D:\\repo-wt',
      count: 2,
      branches: ['feat-a', 'fix-b']
    });
    expect(summary.items).toHaveLength(3);
  });

  it('determines banner and row visibility from setting', () => {
    expect(parseShowDiscoveredSetting('shown')).toBe('shown');
    expect(parseShowDiscoveredSetting('hidden')).toBe('hidden');
    expect(parseShowDiscoveredSetting(undefined)).toBeNull();

    expect(shouldShowDiscoveredBanner(null, 2)).toBe(true);
    expect(shouldShowDiscoveredBanner(null, 0)).toBe(false);
    expect(shouldShowDiscoveredBanner('hidden', 2)).toBe(false);
    expect(shouldShowDiscoveredBanner('shown', 2)).toBe(false);

    expect(shouldShowDiscoveredRows('shown', 2)).toBe(true);
    expect(shouldShowDiscoveredRows('shown', 0)).toBe(false);
    expect(shouldShowDiscoveredRows('hidden', 2)).toBe(false);
    expect(shouldShowDiscoveredRows(null, 2)).toBe(false);
  });

  it('formats compact banner labels for hidden and shown states', () => {
    expect(formatDiscoveredBannerLabel(1, null)).toBe('1 worktree disembunyikan');
    expect(formatDiscoveredBannerLabel(3, 'hidden')).toBe('3 worktree disembunyikan');
    expect(formatDiscoveredBannerLabel(2, 'shown')).toBe('2 worktree ditampilkan');
  });

  it('caps visible groups to 5 unless showAll is true', () => {
    const groups = Array.from({ length: 7 }, (_, i) => ({
      root: `D:\\wt-${i}`,
      count: 1,
      branches: [`branch-${i}`]
    }));
    const collapsed = sliceDiscoveredGroups(groups, false);
    expect(collapsed.visible).toHaveLength(5);
    expect(collapsed.hiddenCount).toBe(2);

    const expanded = sliceDiscoveredGroups(groups, true);
    expect(expanded.visible).toHaveLength(7);
    expect(expanded.hiddenCount).toBe(0);
  });
});
