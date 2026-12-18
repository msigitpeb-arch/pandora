import { describe, expect, it } from 'vitest'
import type { OpenFile } from '@/store/slices/editor/types/open-file'
import { getEditorHeaderCopyState } from './editor-header'

const baseFile = {
  id: 'tab-1',
  worktreeId: 'wt-1',
  language: 'plaintext',
  isDirty: false,
  isPreview: false,
  mode: 'edit'
} as unknown as OpenFile

describe('getEditorHeaderCopyState', () => {
  it('shows only filename for outside-workspace files while keeping full path in title and copyText', () => {
    const fullPath = 'C:\\Users\\demo\\attachments\\shared\\paste-1797570276981-1.png'
    const state = getEditorHeaderCopyState({
      ...baseFile,
      filePath: fullPath,
      relativePath: fullPath
    })
    expect(state.pathLabel).toBe('paste-1797570276981-1.png')
    expect(state.pathTitle).toBe(fullPath)
    expect(state.copyText).toBe(fullPath)
  })

  it('keeps full path label for workspace files', () => {
    const fullPath = 'C:\\repo\\src\\index.ts'
    const state = getEditorHeaderCopyState({
      ...baseFile,
      filePath: fullPath,
      relativePath: 'src/index.ts'
    })
    expect(state.pathLabel).toBe(fullPath)
  })
})
