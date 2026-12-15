import type { PaneProcessExit } from './pane-process-exit'
import type { PtyPaneStartup } from '../pty-connection/startup/pty-pane-startup'

export function resolveTerminalProcessExitRestartStartup(
  processExit: PaneProcessExit
): PtyPaneStartup {
  if (processExit.reason === 'git-bash-console-capacity') {
    return processExit.startup
  }
  if (processExit.reason === 'core-restart' && processExit.startup) {
    const {
      resumeOrigin: _origin,
      resumeProviderSession: _provider,
      resumeSource: _source,
      ...freshStartup
    } = processExit.startup
    return freshStartup
  }
  return null
}
