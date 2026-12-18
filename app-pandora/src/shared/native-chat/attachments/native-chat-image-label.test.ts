import { describe, expect, it } from 'vitest'
import {
  NATIVE_CHAT_IMAGE_LABEL_ENGLISH,
  isNativeChatPastedImagePath,
  nativeChatImageLabel
} from './native-chat-image-label'

describe('native-chat-image-label', () => {
  it('recognizes Tauri pasted image filenames as Pasted image', () => {
    const path = 'C:\\Users\\demo\\AppData\\Local\\Pandora\\attachments\\shared\\paste-1797570276981-1.png'
    expect(isNativeChatPastedImagePath(path)).toBe(true)
    expect(
      nativeChatImageLabel(
        { type: 'image_ref', path },
        NATIVE_CHAT_IMAGE_LABEL_ENGLISH
      )
    ).toBe('Pasted image')
  })

  it('keeps non-pasted filenames as basename', () => {
    const path = 'C:\\Users\\demo\\Pictures\\screenshot.png'
    expect(isNativeChatPastedImagePath(path)).toBe(false)
    expect(
      nativeChatImageLabel(
        { type: 'image_ref', path },
        NATIVE_CHAT_IMAGE_LABEL_ENGLISH
      )
    ).toBe('screenshot.png')
  })
})
