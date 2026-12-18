import { describe, expect, it } from 'vitest'

import { buildWorktreeId, parseWorktreeId, resolveRootWorktreeId } from './worktree-orch-id'

describe('worktree-orch-id', () => {
  it('builds and parses Windows and POSIX ids with and without orch suffix', () => {
    const winBase = buildWorktreeId('1', 'C:\\a\\b')
    expect(winBase).toBe('1::C:\\a\\b')
    expect(parseWorktreeId(winBase)).toEqual({ repoId: '1', path: 'C:\\a\\b' })

    const winSuffixed = buildWorktreeId('1', 'C:\\a\\b', 42)
    expect(winSuffixed).toBe('1::C:\\a\\b#orch-42')
    expect(parseWorktreeId(winSuffixed)).toEqual({ repoId: '1', path: 'C:\\a\\b', orchId: 42 })

    const posixBase = buildWorktreeId('2', '/Users/dev/app')
    expect(posixBase).toBe('2::/Users/dev/app')
    expect(parseWorktreeId(posixBase)).toEqual({ repoId: '2', path: '/Users/dev/app' })

    const posixSuffixed = buildWorktreeId('2', '/Users/dev/app', 7)
    expect(posixSuffixed).toBe('2::/Users/dev/app#orch-7')
    expect(parseWorktreeId(posixSuffixed)).toEqual({
      repoId: '2',
      path: '/Users/dev/app',
      orchId: 7
    })
  })

  it('gives smallest-id root the unsuffixed id and others #orch-<id>', () => {
    const roots = [
      { id: 10, worktree_path: 'C:\\a\\b' },
      { id: 15, worktree_path: 'C:/a/b' }
    ]
    expect(resolveRootWorktreeId('1', roots[0], roots)).toBe('1::C:\\a\\b')
    expect(resolveRootWorktreeId('1', roots[1], roots)).toBe('1::C:/a/b#orch-15')
  })
})
