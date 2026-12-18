import { addAppKeyListener, removeAppKeyListener } from '../lib/keyboard/app-keyboard-router'
import { useAppStore } from '../store'

function isSettingsShortcut(event: KeyboardEvent): boolean {
  return (
    (event.ctrlKey || event.metaKey) &&
    !event.altKey &&
    !event.shiftKey &&
    (event.key === ',' || event.code === 'Comma')
  )
}

function isShortcutRecorderTarget(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('[data-shortcut-recorder-active]') !== null
}

export function installTauriSettingsShortcut(): () => void {
  const onKeyDown = (event: KeyboardEvent): void => {
    if (
      event.defaultPrevented ||
      event.isComposing ||
      !isSettingsShortcut(event) ||
      isShortcutRecorderTarget(event.target)
    ) {
      return
    }
    event.preventDefault()
    event.stopImmediatePropagation()
    useAppStore.getState().setActiveView('settings')
  }
  addAppKeyListener('keydown', onKeyDown, { first: true })
  return () => removeAppKeyListener('keydown', onKeyDown)
}
