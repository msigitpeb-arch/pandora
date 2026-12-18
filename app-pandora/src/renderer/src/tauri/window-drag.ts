import { getCurrentWindow } from '@tauri-apps/api/window'
import { isTauriRuntime } from './api/window-api'

const INTERACTIVE_SELECTOR = [
  'button',
  'a',
  'input',
  'textarea',
  'select',
  'option',
  '[role="button"]',
  '[role="menuitem"]',
  '[role="tab"]',
  '[contenteditable="true"]'
].join(', ')

function getAppRegion(element: Element): string {
  const style = window.getComputedStyle(element)
  return (
    style.getPropertyValue('app-region').trim() ||
    style.getPropertyValue('-webkit-app-region').trim()
  )
}

function isDraggableTarget(target: EventTarget | null): boolean {
  let current: Element | null =
    target instanceof Element ? target : target instanceof Node ? target.parentElement : null

  if (current?.closest(INTERACTIVE_SELECTOR)) {
    return false
  }

  while (current) {
    const region = getAppRegion(current)
    if (region === 'no-drag') {
      return false
    }
    if (region === 'drag') {
      return true
    }
    current = current.parentElement
  }

  return false
}

export function installTauriWindowDrag(): () => void {
  if (!isTauriRuntime()) {
    return () => {}
  }

  const onMouseDown = (event: MouseEvent): void => {
    if (event.button !== 0 || !isDraggableTarget(event.target)) {
      return
    }
    const win = getCurrentWindow()
    if (event.detail === 2) {
      void win.toggleMaximize()
      return
    }
    if (event.detail === 1) {
      void win.startDragging()
    }
  }

  document.addEventListener('mousedown', onMouseDown)
  return () => {
    document.removeEventListener('mousedown', onMouseDown)
  }
}
