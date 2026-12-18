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

export type StructuredChatAgentId = 'claude' | 'codex'

export function hasStructuredChatToggle(agentId: string): agentId is StructuredChatAgentId {
  return agentId === 'claude' || agentId === 'codex'
}

export function structuredAckSettingKey(agentId: StructuredChatAgentId): string {
  return `agent.structured_ack.${agentId}`
}

export const CLAUDE_STRUCTURED_ACK_SETTING_KEY = structuredAckSettingKey('claude')

export async function readStructuredChatAck(agentId: StructuredChatAgentId): Promise<boolean> {
  if (!isTauriRuntime()) return false
  const entries = await coreCall<CoreAgentListEntry[]>('agent.list', {})
  if (!Array.isArray(entries)) return false
  const entry = entries.find((item) => item.id === agentId)
  return entry?.chat?.ack === true
}

export async function readClaudeChatAck(): Promise<boolean> {
  return readStructuredChatAck('claude')
}

export async function refreshLocalStructuredAgentsRoster(): Promise<void> {
  forgetHostStructuredAgents([LOCAL_EXECUTION_HOST_ID])
  await relearnHostStructuredAgents(
    LOCAL_EXECUTION_HOST_ID,
    readLocalRuntimeCapabilitiesOrUnknown(),
    undefined
  )
}

export async function setStructuredChatAck(
  agentId: StructuredChatAgentId,
  ack: boolean
): Promise<void> {
  if (!isTauriRuntime()) return
  await coreCall('setting.set', { key: structuredAckSettingKey(agentId), value: ack })
  await refreshLocalStructuredAgentsRoster()
}

export async function setClaudeChatAck(ack: boolean): Promise<void> {
  return setStructuredChatAck('claude', ack)
}

const CHAT_MODE_ERRORS: Record<
  StructuredChatAgentId,
  { enable: [string, string]; disable: [string, string] }
> = {
  claude: {
    enable: ['settings.agents.claudeChatModeEnableFailed', 'Could not enable Claude chat mode.'],
    disable: ['settings.agents.claudeChatModeDisableFailed', 'Could not disable Claude chat mode.']
  },
  codex: {
    enable: ['settings.agents.codexChatModeEnableFailed', 'Could not enable Codex chat mode.'],
    disable: ['settings.agents.codexChatModeDisableFailed', 'Could not disable Codex chat mode.']
  }
}

function notifyStructuredChatModeError(
  t: ReturnType<typeof useTranslate>,
  agentId: StructuredChatAgentId,
  next: boolean,
  error: unknown
): void {
  const [key, fallback] = next ? CHAT_MODE_ERRORS[agentId].enable : CHAT_MODE_ERRORS[agentId].disable
  toast.error(t(key, fallback))
  console.warn(`[tauri-${agentId}-chat-mode] failed to update structured ack`, error)
}

function useInitialStructuredChatAck(
  agentId: StructuredChatAgentId,
  setAck: (value: boolean) => void
): void {
  useEffect(() => {
    if (!isTauriRuntime()) return
    let cancelled = false
    void readStructuredChatAck(agentId)
      .then((value) => {
        if (!cancelled) setAck(value)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [agentId, setAck])
}

export function useStructuredChatMode(agentId: StructuredChatAgentId = 'claude') {
  const t = useTranslate()
  const [ack, setAck] = useState(false)
  const [saving, setSaving] = useState(false)
  const [dialogOpen, setDialogOpen] = useState(false)

  useInitialStructuredChatAck(agentId, setAck)

  const applyAck = useCallback(
    async (next: boolean): Promise<boolean> => {
      setSaving(true)
      try {
        await setStructuredChatAck(agentId, next)
        setAck(next)
        return true
      } catch (error) {
        notifyStructuredChatModeError(t, agentId, next, error)
        return false
      } finally {
        setSaving(false)
      }
    },
    [agentId, t]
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

export function useClaudeChatMode() {
  return useStructuredChatMode('claude')
}
