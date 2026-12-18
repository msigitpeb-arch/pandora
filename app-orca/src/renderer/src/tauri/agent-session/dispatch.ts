import type { RuntimeEnvironmentSubscriptionHandle } from '../../../../preload/api/runtime/runtime-api'
import type { RuntimeRpcResponse } from '../../../../shared/remote-runtime/rpc/runtime-rpc-envelope'
import {
  handleAgentSessionCancel,
  handleAgentSessionHold,
  handleAgentSessionRelease,
  handleAgentSessionRespondToApproval
} from './cancel-respond'
import { isRecord, okAgentSessionRpc, readNonEmptyString } from './capabilities'
import { unbindSession } from './session-registry'
import { handleAgentSessionCreate } from './create'
import { handleAgentSessionHistory } from './history'
import { handleAgentSessionOptions, handleAgentSessionSetOption } from './options'
import { handleAgentSessionAgents, handleAgentSessionCreateSupport } from './roster'
import { handleAgentSessionSend } from './send'
import { handleAgentSessionSetTargetSelection } from './target-selection'
import {
  subscribeAgentSessionStatus,
  subscribeAgentSessionTurnCompletions
} from './status-stream'
import { subscribeAgentSession } from './subscribe'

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
    case 'agentSession.cancel':
      return handleAgentSessionCancel(params)
    case 'agentSession.respondToApproval':
      return handleAgentSessionRespondToApproval(params)
    case 'agentSession.options':
      return handleAgentSessionOptions(params)
    case 'agentSession.setOption':
      return handleAgentSessionSetOption(params)
    case 'agentSession.setTargetSelection':
      return handleAgentSessionSetTargetSelection(params)
    case 'agentSession.hold':
      return handleAgentSessionHold()
    case 'agentSession.release':
      return handleAgentSessionRelease()
    case 'agentSession.close': {
      const sessionId = isRecord(params) ? readNonEmptyString(params, 'sessionId') : undefined
      if (sessionId) unbindSession(sessionId)
      return okAgentSessionRpc('tauri-agent-session-close', { ok: true })
    }
    default:
      return null
  }
}

export async function dispatchAgentSessionSubscribe(
  method: string,
  params: unknown,
  callback: (response: RuntimeRpcResponse<unknown>) => void
): Promise<RuntimeEnvironmentSubscriptionHandle | null> {
  switch (method) {
    case 'agentSession.subscribe':
      return subscribeAgentSession(params, callback)
    case 'agentSession.subscribeStatus':
      return subscribeAgentSessionStatus(params, callback)
    case 'agentSession.subscribeTurnCompletions':
      return subscribeAgentSessionTurnCompletions(params, callback)
    default:
      return null
  }
}
