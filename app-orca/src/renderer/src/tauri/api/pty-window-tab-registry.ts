import type { AgentPaneLaunchRequest } from '../../../../shared/agent-launch/contracts/agent-pane-launch-request'
import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import type { StartupCommandDelivery } from '../../../../shared/agent-launch/startup/codex-startup-delivery'

export interface PendingWindowTabStart {
  cwd?: string
  shell?: string
  command?: string
  env?: Record<string, string>
  envToDelete?: string[]
  startupPrompt?: string
  launchAgent?: TuiAgent
  agentLaunch?: AgentPaneLaunchRequest
  startupCommandDelivery?: StartupCommandDelivery
}

const pendingStarts = new Map<string, PendingWindowTabStart>()
const boundPtyByPaneKey = new Map<string, string>()

export function registerPendingWindowTabStart(
  paneKey: string,
  start: PendingWindowTabStart
): void {
  boundPtyByPaneKey.delete(paneKey)
  pendingStarts.set(paneKey, start)
}

export function consumePendingWindowTabStart(
  paneKey: string
): PendingWindowTabStart | undefined {
  const entry = pendingStarts.get(paneKey)
  if (entry) {
    pendingStarts.delete(paneKey)
  }
  return entry
}

export function getBoundPanePtyId(paneKey: string): string | undefined {
  return boundPtyByPaneKey.get(paneKey)
}

export function getPaneKeyByPtyId(ptyId: string): string | undefined {
  for (const [paneKey, boundId] of boundPtyByPaneKey) {
    if (boundId === ptyId) {
      return paneKey
    }
  }
  return undefined
}

export function bindPanePtyId(paneKey: string, ptyId: string): void {
  boundPtyByPaneKey.set(paneKey, ptyId)
}

export function clearPaneWindowTabState(paneKey: string): void {
  pendingStarts.delete(paneKey)
  boundPtyByPaneKey.delete(paneKey)
}

export function clearBoundPaneByPtyId(ptyId: string): void {
  for (const [paneKey, boundId] of boundPtyByPaneKey) {
    if (boundId === ptyId) {
      boundPtyByPaneKey.delete(paneKey)
    }
  }
}

export function resetWindowTabStartRegistry(): void {
  pendingStarts.clear()
  boundPtyByPaneKey.clear()
}
