import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import { useTranslate } from '@/i18n/use-translate'
import { readLocalRuntimeCapabilitiesOrUnknown } from '@/runtime/hosts/capabilities/local-runtime-capabilities'
import {
  forgetHostStructuredAgents,
  relearnHostStructuredAgents
} from '@/runtime/native-chat/agent-catalogs/host-structured-agents'
import { coreCall, isTauriRuntime } from '../core/core-client'
import type { CoreAgentListEntry } from './core-types'

export const CLAUDE_STRUCTURED_ACK_SETTING_KEY = 'agent.structured_ack.claude'

export async function readClaudeChatAck(): Promise<boolean> {
  if (!isTauriRuntime()) return false
  const entries = await coreCall<CoreAgentListEntry[]>('agent.list', {})
  if (!Array.isArray(entries)) return false
  const claude = entries.find((entry) => entry.id === 'claude')
  return claude?.chat?.ack === true
}

export async function refreshLocalStructuredAgentsRoster(): Promise<void> {
  forgetHostStructuredAgents([LOCAL_EXECUTION_HOST_ID])
  await relearnHostStructuredAgents(
    LOCAL_EXECUTION_HOST_ID,
    readLocalRuntimeCapabilitiesOrUnknown(),
    undefined
  )
}

export async function setClaudeChatAck(ack: boolean): Promise<void> {
  if (!isTauriRuntime()) return
  await coreCall('setting.set', { key: CLAUDE_STRUCTURED_ACK_SETTING_KEY, value: ack })
  await refreshLocalStructuredAgentsRoster()
}

function notifyClaudeChatModeError(
  t: ReturnType<typeof useTranslate>,
  next: boolean,
  error: unknown
): void {
  toast.error(
    next
      ? t('settings.agents.claudeChatModeEnableFailed', 'Could not enable Claude chat mode.')
      : t('settings.agents.claudeChatModeDisableFailed', 'Could not disable Claude chat mode.')
  )
  console.warn('[tauri-claude-chat-mode] failed to update structured ack', error)
}

function useInitialClaudeChatAck(setAck: (value: boolean) => void): void {
  useEffect(() => {
    if (!isTauriRuntime()) return
    let cancelled = false
    void readClaudeChatAck()
      .then((value) => {
        if (!cancelled) setAck(value)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [setAck])
}

export function useClaudeChatMode() {
  const t = useTranslate()
  const [ack, setAck] = useState(false)
  const [saving, setSaving] = useState(false)
  const [dialogOpen, setDialogOpen] = useState(false)

  useInitialClaudeChatAck(setAck)

  const applyAck = useCallback(
    async (next: boolean): Promise<boolean> => {
      setSaving(true)
      try {
        await setClaudeChatAck(next)
        setAck(next)
        return true
      } catch (error) {
        notifyClaudeChatModeError(t, next, error)
        return false
      } finally {
        setSaving(false)
      }
    },
    [t]
  )

  const handleSwitchChange = useCallback(
    (next: boolean): void => {
      if (saving) return
      if (next) {
        setDialogOpen(true)
        return
      }
      void applyAck(false)
    },
    [applyAck, saving]
  )

  const confirmEnable = useCallback(async (): Promise<void> => {
    if (await applyAck(true)) setDialogOpen(false)
  }, [applyAck])

  const cancelEnable = useCallback((): void => {
    if (!saving) setDialogOpen(false)
  }, [saving])

  return { ack, saving, dialogOpen, handleSwitchChange, confirmEnable, cancelEnable }
}
