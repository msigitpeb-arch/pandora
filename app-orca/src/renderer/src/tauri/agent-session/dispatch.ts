import type { RuntimeRpcResponse } from '../../../../shared/remote-runtime/rpc/runtime-rpc-envelope'
import { okAgentSessionRpc } from './capabilities'
import { handleAgentSessionCreate } from './create'
import { handleAgentSessionHistory } from './history'
import { handleAgentSessionAgents, handleAgentSessionCreateSupport } from './roster'
import { handleAgentSessionSend } from './send'

export async function dispatchAgentSessionCall(
  method: string,
  params: unknown
): Promise<RuntimeRpcResponse<unknown> | null> {
  switch (method) {
    case 'agentSession.agents':
      return handleAgentSessionAgents()
    case 'agentSession.createSupport':
      return handleAgentSessionCreateSupport(params)
    case 'agentSession.create':
      return handleAgentSessionCreate(params)
    case 'agentSession.send':
      return handleAgentSessionSend(params)
    case 'agentSession.history':
      return handleAgentSessionHistory(params)
    case 'agentSession.close':
      return okAgentSessionRpc('tauri-agent-session-close', { ok: true })
    default:
      return null
  }
}
