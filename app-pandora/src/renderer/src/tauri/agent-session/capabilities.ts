import {
  AGENT_SESSION_CONVERSATION_STOP_RUNTIME_CAPABILITY,
  AGENT_SESSION_PROMPT_CANCEL_RUNTIME_CAPABILITY,
  AGENT_SESSION_REPEATED_STOP_RUNTIME_CAPABILITY
} from '../../../../shared/agent-session/lifecycle/stopping/agent-session-stop-capabilities'
import { STRUCTURED_AGENT_SESSION_RUNTIME_CAPABILITY } from '../../../../shared/agent-session/capabilities/agent-session-runtime-capabilities'
import { STRUCTURED_AGENT_SESSION_REGISTERED_AGENTS_RUNTIME_CAPABILITY } from '../../../../shared/agent-session/capabilities/structured-agent-session-surface-capabilities'
import type { RuntimeRpcResponse } from '../../../../shared/remote-runtime/rpc/runtime-rpc-envelope'

export const TAURI_AGENT_SESSION_CAPABILITIES = [
  STRUCTURED_AGENT_SESSION_RUNTIME_CAPABILITY,
  STRUCTURED_AGENT_SESSION_REGISTERED_AGENTS_RUNTIME_CAPABILITY,
  AGENT_SESSION_CONVERSATION_STOP_RUNTIME_CAPABILITY,
  AGENT_SESSION_PROMPT_CANCEL_RUNTIME_CAPABILITY,
  AGENT_SESSION_REPEATED_STOP_RUNTIME_CAPABILITY
] as const

export const TAURI_RUNTIME_META = { runtimeId: 'tauri-local' } as const

const IMAGE_PROMPT_AGENTS = new Set(['claude', 'codex'])

export function supportsImagePrompts(agentId?: string): boolean {
  return agentId !== undefined && IMAGE_PROMPT_AGENTS.has(agentId)
}

export function okAgentSessionRpc<T>(id: string, result: T): RuntimeRpcResponse<T> {
  return { id, ok: true, result, _meta: TAURI_RUNTIME_META }
}

export function errAgentSessionRpc(
  id: string,
  code: string,
  message: string
): RuntimeRpcResponse<never> {
  return { id, ok: false, error: { code, message }, _meta: TAURI_RUNTIME_META }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function readNonEmptyString(
  obj: Record<string, unknown>,
  key: string
): string | undefined {
  const val = obj[key]
  return typeof val === 'string' && val.trim().length > 0 ? val : undefined
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
