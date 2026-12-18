import { useEffect, useRef, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import {
  formatSyncErrorMessage,
  refreshAgentModels,
  reloadAgentInstallInfo
} from '@/tauri/api/agent-install-info'
import { toCoreAgentId, type CoreAgentId } from '@/tauri/api/tauri-agent-catalog'
import { isTauriRuntime } from '@/tauri/core/core-client'
import { retryAgentPickerCatalog } from './agent-launch-picker-acquisition'
import { keepsRicherAgentModelListing } from '../../../../shared/agent-session/options/model-catalog/agent-model-catalog-ownership'
import type { AgentPickerEntry } from '../../../../shared/agent-launch/picker/agent-launch-picker'

// A fast answer still spins long enough to read as a refresh.
const MIN_SPIN_MS = 400

const CORE_MODEL_SYNC_AGENTS = new Set<CoreAgentId>(['agy', 'opencode', 'codex', 'claude'])

function canRefreshAgentPickerModels(entry: AgentPickerEntry): boolean {
  if (!entry.ownerKey || !entry.surfaces.length || entry.catalogRead === 'unsupported') {
    return false
  }
  if (isTauriRuntime()) {
    const coreId = toCoreAgentId(entry.agent)
    return coreId !== null && CORE_MODEL_SYNC_AGENTS.has(coreId)
  }
  return keepsRicherAgentModelListing(entry.agent)
}

async function syncTauriAgentModels(
  ownerKey: string,
  agent: AgentPickerEntry['agent']
): Promise<void> {
  const coreId = toCoreAgentId(agent)
  if (!coreId) return
  try {
    await refreshAgentModels(coreId)
    void reloadAgentInstallInfo().catch(() => {})
    retryAgentPickerCatalog(ownerKey, agent, true)
  } catch (error) {
    toast.error(`Sync failed: ${formatSyncErrorMessage(error)}`)
  }
}

/** Has the host list the agent's models again, for a list that came back short or stale. */
export function AgentPickerRefreshModelsButton({
  entry,
  disabled
}: {
  entry: AgentPickerEntry
  disabled?: boolean
}): React.JSX.Element | null {
  const t = useTranslate()
  const [clicked, setClicked] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const spin = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(spin.current), [])
  if (!canRefreshAgentPickerModels(entry)) {
    return null
  }
  const ownerKey = entry.ownerKey!
  const refreshing = clicked || syncing || entry.catalogRead === 'pending'
  const label = t('agentPicker.refreshModels', 'Refresh models')
  const refresh = () => {
    setClicked(true)
    clearTimeout(spin.current)
    spin.current = setTimeout(() => setClicked(false), MIN_SPIN_MS)
    if (!isTauriRuntime()) {
      retryAgentPickerCatalog(ownerKey, entry.agent, true)
      return
    }
    setSyncing(true)
    void syncTauriAgentModels(ownerKey, entry.agent).finally(() => {
      setSyncing(false)
    })
  }
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={label}
          disabled={disabled || refreshing}
          onClick={refresh}
          // The model list picks its highlighted row on Enter; this button's keys are its own.
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault()
              event.stopPropagation()
              refresh()
            }
          }}
        >
          <RefreshCw className={cn(refreshing && 'animate-spin')} />
        </Button>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={4}>
        {label}
      </TooltipContent>
    </Tooltip>
  )
}
