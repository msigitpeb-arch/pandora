import { useState } from 'react'
import { ExternalLink, RefreshCw } from 'lucide-react'
import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/class-names'
import { isTauriRuntime } from '../core/core-client'
import { toCoreAgentId } from '../api/tauri-agent-catalog'
import {
  formatRelativeSyncTime,
  openDesktopApp,
  refreshAgentModels,
  reloadAgentInstallInfo,
  useAgentInstallInfo,
  type AgentInstallInfo
} from '../api/agent-install-info'
import { refreshLocalStructuredAgentsRoster } from './claude-chat-mode'

const UPDATE_COMMANDS: Partial<Record<string, string>> = {
  claude: 'claude update'
}

const AGENT_DISPLAY_NAMES: Record<string, string> = {
  agy: 'Antigravity',
  claude: 'Claude',
  codex: 'Codex',
  gemini: 'Gemini',
  opencode: 'OpenCode'
}

function formatUpdateHintMessage(agentId: string, hint: string): string {
  const cmd = UPDATE_COMMANDS[agentId]
  const action = cmd
    ? `Run \`${cmd}\` in your terminal.`
    : `Update the ${AGENT_DISPLAY_NAMES[agentId] ?? agentId} CLI in your terminal.`
  return `CLI update needed: ${hint}. ${action} Pandora never updates or signs in to your agents, to keep your account safe.`
}

function formatAppVersion(version?: string): string {
  if (!version) return 'Installed'
  return version.startsWith('v') ? `Installed ${version}` : `Installed v${version}`
}

function AgentInstallInfoInner({ info }: { info: AgentInstallInfo }): React.JSX.Element {
  const [resyncing, setResyncing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleResync = async (): Promise<void> => {
    setResyncing(true)
    setError(null)
    try {
      await refreshAgentModels(info.id)
      await reloadAgentInstallInfo()
      await refreshLocalStructuredAgentsRoster()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to sync models')
    } finally {
      setResyncing(false)
    }
  }

  const handleOpen = async (path: string): Promise<void> => {
    setError(null)
    try {
      await openDesktopApp(path)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to open app')
    }
  }

  const cliDetail = info.cli.bundledApp
    ? `bundled with ${info.cli.bundledApp}`
    : (info.cli.path ?? '')

  return (
    <div className="mt-2 space-y-1 text-2xs text-muted-foreground @sm/agent-row:pl-10">
      <div className="flex min-w-0 items-center gap-1.5">
        <span className="shrink-0 font-medium text-foreground/80">CLI:</span>
        {info.cli.installed ? (
          <span className="truncate" title={info.cli.path ?? undefined}>
            {info.cli.version ?? 'Installed'}
            {cliDetail ? ` · ${cliDetail}` : ''}
          </span>
        ) : (
          <span>Not installed</span>
        )}
      </div>
      {info.desktopApps.map((app) => (
        <div key={app.name} className="flex flex-wrap items-center gap-2">
          <span className="font-medium text-foreground/80">{app.name}:</span>
          <span>{app.installed ? formatAppVersion(app.version) : 'Not installed'}</span>
          {app.installed && app.path && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => void handleOpen(app.path as string)}
              className="h-5 gap-1 px-1.5 text-2xs text-muted-foreground hover:text-foreground"
            >
              Open
              <ExternalLink className="size-2.5" />
            </Button>
          )}
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-foreground/80">Models:</span>
        <span>
          {info.models.count} {info.models.count === 1 ? 'model' : 'models'}
          {' · '}
          {info.models.syncedAtUnix !== undefined
            ? `synced ${formatRelativeSyncTime(info.models.syncedAtUnix)} (${info.models.source})`
            : `Not synced yet (${info.models.source})`}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          disabled={resyncing}
          onClick={() => void handleResync()}
          className="h-5 gap-1 px-1.5 text-2xs text-muted-foreground hover:text-foreground"
        >
          <RefreshCw className={cn('size-2.5', resyncing && 'animate-spin')} />
          {resyncing ? 'Syncing…' : 'Resync'}
        </Button>
      </div>
      {info.models.updateHint && (
        <p className="text-2xs text-destructive">
          {formatUpdateHintMessage(info.id, info.models.updateHint)}
        </p>
      )}
      {error && <p className="text-2xs text-destructive">{error}</p>}
    </div>
  )
}

export function AgentInstallInfoControl({
  agentId
}: {
  agentId: TuiAgent
}): React.JSX.Element | null {
  const coreId = isTauriRuntime() ? toCoreAgentId(agentId) : null
  const info = useAgentInstallInfo(coreId)
  if (!coreId || !info) return null
  return <AgentInstallInfoInner info={info} />
}
