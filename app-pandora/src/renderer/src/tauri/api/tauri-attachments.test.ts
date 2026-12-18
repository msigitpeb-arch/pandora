// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const invokeMock = vi.fn()
const coreCallMock = vi.fn()

vi.mock('@tauri-apps/api/core', () => ({
  invoke: (...args: unknown[]) => invokeMock(...args)
}))

vi.mock('../core/core-client', () => ({
  coreCall: (...args: unknown[]) => coreCallMock(...args),
  isTauriRuntime: () => true,
  onCoreEvent: () => () => {}
}))

vi.mock('@/store', async () => {
  const { create } = await import('zustand')
  return { useAppStore: create(() => ({})) }
})

import { createTauriFsApi } from './fs-api'
import { createTauriShellApi } from './shell-api'
import { createTauriUiApi } from './ui-api'
import { useNativeChatComposerAttachments } from '../../components/native-chat/attachments/chips/use-native-chat-composer-attachments'
import { useNativeChatFileAttachmentActions } from '../../components/native-chat/attachments/intake/use-native-chat-file-attachment-actions'
import { useNativeChatExternalAttachments } from '../../components/native-chat/attachments/intake/use-native-chat-external-attachments'
import { useNativeChatComposerPaste } from '../../components/native-chat/paste/use-native-chat-composer-paste'
import { clearNativeChatComposerDraftsForTests } from '../../components/native-chat/drafts/native-chat-draft-reset'

const noop = () => {}

describe('tauri attachments (+ button and image paste)', () => {
  beforeEach(() => {
    invokeMock.mockReset()
    coreCallMock.mockReset()
    clearNativeChatComposerDraftsForTests()
    const shell = createTauriShellApi()
    const ui = createTauriUiApi()
    const fs = createTauriFsApi()
    vi.stubGlobal('api', { shell, ui, fs })
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('plus button calls Tauri dialog and adds image attachment chip', async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === 'pick_attachments') return ['/tmp/photo.png']
      if (cmd === 'stat_local_file') {
        return { size: 123, isDirectory: false, isFile: true, isSymlink: false, mtimeMs: 1 }
      }
      return null
    })
    coreCallMock.mockRejectedValue(new Error('outside workspace'))

    const setNotice = vi.fn()
    const setDraft = vi.fn()
    const { result } = renderHook(() => {
      const attachments = useNativeChatComposerAttachments({
        attachmentScopeKey: 'structured:1',
        allowWithoutTarget: true,
        acceptsImages: true,
        imageReferences: true,
        caret: 0,
        disabled: false,
        isComposing: () => false,
        resolveTarget: () => null,
        textareaRef: { current: null },
        setCaret: noop,
        setDraft,
        setNotice
      })
      const external = useNativeChatExternalAttachments({
        terminalTabId: 'tab-1',
        draftScopeKey: 'structured:1',
        structuredSession: {
          sessionId: '1',
          runtimeEnvironmentId: null,
          sessionPending: false,
          attachmentStagingScope: 'structured:1'
        },
        disabled: false,
        attachResolvedPaths: attachments.attachResolvedPaths,
        pendingChips: attachments.pendingChips,
        setNotice
      })
      const actions = useNativeChatFileAttachmentActions(external.captureExternalDrop)
      return { attachments, actions }
    })

    await act(async () => {
      result.current.actions.pickAttachments()
      await new Promise((r) => setTimeout(r, 20))
    })

    expect(invokeMock).toHaveBeenCalledWith('pick_attachments')
    expect(invokeMock).not.toHaveBeenCalledWith(
      'register_picked_attachments',
      expect.anything()
    )
    expect(invokeMock).not.toHaveBeenCalledWith('plugin:dialog|open', expect.anything())
    expect(result.current.attachments.imageAttachments.map((a) => a.path)).toEqual([
      '/tmp/photo.png'
    ])
  })

  it('image paste in Tauri saves via save_pasted_image and adds chip', async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === 'save_pasted_image') return '/data/attachments/shared/paste-1.png'
      return null
    })

    const setNotice = vi.fn()
    const setDraft = vi.fn()
    const { result } = renderHook(() => {
      const attachments = useNativeChatComposerAttachments({
        attachmentScopeKey: 'structured:2',
        allowWithoutTarget: true,
        acceptsImages: true,
        imageReferences: true,
        caret: 0,
        disabled: false,
        isComposing: () => false,
        resolveTarget: () => null,
        textareaRef: { current: null },
        setCaret: noop,
        setDraft,
        setNotice
      })
      const paste = useNativeChatComposerPaste({
        ...attachments,
        attachmentScopeKey: 'structured:2',
        acceptsImages: true,
        targetKey: 't2',
        disabled: false,
        caret: 0,
        resolveAttachmentOwner: () => ({ kind: 'local', structuredSessionId: '2' }),
        attachCopiedFiles: noop,
        captureCopiedFiles: () => async () => {},
        insertTypedText: () => false,
        setCaret: noop,
        setNotice
      })
      return { attachments, paste }
    })

    const clipboardData = new DataTransfer()
    clipboardData.items.add(new File(['pngbytes'], 'clip.png', { type: 'image/png' }))

    await act(async () => {
      result.current.paste.handlePaste(
        new ClipboardEvent('paste', { clipboardData, cancelable: true })
      )
      await new Promise((r) => setTimeout(r, 20))
    })

    expect(invokeMock).toHaveBeenCalledWith(
      'save_pasted_image',
      expect.objectContaining({ mime: 'image/png' })
    )
    expect(result.current.attachments.imageAttachments.map((a) => a.path)).toEqual([
      '/data/attachments/shared/paste-1.png'
    ])
  })

  it('image paste error from save_pasted_image reports notice', async () => {
    invokeMock.mockRejectedValue(new Error('Image is too large (max 20 MB).'))

    const setNotice = vi.fn()
    const { result } = renderHook(() => {
      const attachments = useNativeChatComposerAttachments({
        attachmentScopeKey: 'structured:3',
        allowWithoutTarget: true,
        acceptsImages: true,
        imageReferences: true,
        caret: 0,
        disabled: false,
        isComposing: () => false,
        resolveTarget: () => null,
        textareaRef: { current: null },
        setCaret: noop,
        setDraft: noop,
        setNotice
      })
      const paste = useNativeChatComposerPaste({
        ...attachments,
        attachmentScopeKey: 'structured:3',
        acceptsImages: true,
        targetKey: 't3',
        disabled: false,
        caret: 0,
        resolveAttachmentOwner: () => ({ kind: 'local', structuredSessionId: '3' }),
        attachCopiedFiles: noop,
        captureCopiedFiles: () => async () => {},
        insertTypedText: () => false,
        setCaret: noop,
        setNotice
      })
      return { attachments, paste }
    })

    const clipboardData = new DataTransfer()
    clipboardData.items.add(new File(['pngbytes'], 'big.png', { type: 'image/png' }))

    await act(async () => {
      result.current.paste.handlePaste(
        new ClipboardEvent('paste', { clipboardData, cancelable: true })
      )
      await new Promise((r) => setTimeout(r, 20))
    })

    expect(result.current.attachments.imageAttachments).toEqual([])
    expect(setNotice).toHaveBeenCalled()
  })

  it('readFile routes user-file attachment images to read_attachment_image and others to core', async () => {
    const fs = createTauriFsApi()
    invokeMock.mockResolvedValue({
      content: 'AQID',
      isBinary: true,
      size: 3,
      mimeType: 'image/png'
    })
    coreCallMock.mockResolvedValue({
      content: 'hello',
      isBinary: false,
      size: 5,
      mtimeMs: 1
    })

    const imgRes = await fs.readFile({
      filePath: 'C:\\x\\attachments\\shared\\paste-1-1.png',
      access: { kind: 'user-file' }
    })
    expect(invokeMock).toHaveBeenCalledWith('read_attachment_image', {
      path: 'C:\\x\\attachments\\shared\\paste-1-1.png'
    })
    expect(coreCallMock).not.toHaveBeenCalled()
    expect(imgRes).toEqual({
      content: 'AQID',
      isBinary: true,
      size: 3,
      mimeType: 'image/png'
    })

    await fs.readFile({
      filePath: 'C:\\x\\other\\paste-1-1.png',
      access: { kind: 'user-file' }
    })
    await fs.readFile({
      filePath: 'C:\\x\\attachments\\shared\\notes.txt',
      access: { kind: 'user-file' }
    })
    expect(coreCallMock).toHaveBeenCalledTimes(2)
    expect(invokeMock).toHaveBeenCalledTimes(1)
  })
})
