import { beforeEach, describe, expect, it, vi } from 'vitest'

type EventCb = (data: Record<string, unknown>) => void

const mockState = vi.hoisted(() => ({
  coreCall: vi.fn(),
  eventListeners: new Map<string, Set<EventCb>>()
}))

vi.mock('../core/core-client', () => ({
  isTauriRuntime: () => true,
  coreCall: (...args: unknown[]) => mockState.coreCall(...args),
  onCoreEvent: (topic: string, cb: EventCb) => {
    let set = mockState.eventListeners.get(topic)
    if (!set) {
      set = new Set()
      mockState.eventListeners.set(topic, set)
    }
    set.add(cb)
    return () => set?.delete(cb)
  },
  onCoreReconnect: () => () => {}
}))

import type { AgentSessionSubscribeEvent } from '../../../../shared/agent-session/agent-session-wire'
import { AGENT_SESSION_CONVERSATION_STOP_RUNTIME_CAPABILITY } from '../../../../shared/agent-session/lifecycle/stopping/agent-session-stop-capabilities'
import {
  EMPTY_STRUCTURED_AGENT_SESSION,
  reduceStructuredAgentSession
} from '../../../../shared/agent-session/view/live-read/structured-agent-session-reducer'
import {
  runningStructuredAgentSessionTurnId,
  structuredAgentSessionHostSaysWorking
} from '../../../../shared/agent-session/view/structured-agent-session-live-turn'
import { isStructuredAgentSessionMainAgentWorking } from '../../../../shared/agent-session/view/structured-agent-session-main-agent-working'
import { structuredAgentSessionStopControl } from '../../../../shared/agent-session/view/structured-agent-session-stop-control'
import { nativeChatComposerSendState } from '../../components/native-chat/composer/submit/native-chat-composer-send-state'
import { createTauriRuntimeApi } from '../api/runtime-api'
import { registerSession, resetAgentSessionRegistryForTests } from './session-registry'

const UUID = '22222222-3333-4444-8555-666666666666'
const stubTranslate = ((_key: string, fallback?: string) => fallback ?? '') as unknown as Parameters<
  typeof nativeChatComposerSendState
>[1]

function evaluateComposerStop(
  sessionState: ReturnType<typeof reduceStructuredAgentSession>,
  stopsConversation: boolean,
  onCancel: () => Promise<unknown>
) {
  const turnId = runningStructuredAgentSessionTurnId({
    items: sessionState.items,
    latestTurn: sessionState.latestTurn
  })
  const isWorking = structuredAgentSessionHostSaysWorking(sessionState.working, () =>
    isStructuredAgentSessionMainAgentWorking(turnId, sessionState.submissions, sessionState.fence)
  )
  const stopControl = structuredAgentSessionStopControl({
    published: true,
    host: {
      stopsConversation: stopsConversation && sessionState.fence !== null,
      stop: () => onCancel()
    },
    transportState: { turnId, isWorking },
    sends: { sending: false, stopSends: () => {} }
  })
  const sendButton = nativeChatComposerSendState(
    {
      agent: 'antigravity',
      draft: '',
      messageDelivery: false,
      imageAttachments: [],
      pastedTextSaving: false,
      disabled: false,
      structuredTransport: {
        optionSnapshot: [],
        sendOut: false
      },
      editSession: undefined,
      isWorking: stopControl.canStop,
      canStop: stopControl.canStop
    },
    stubTranslate
  )
  return { stopControl, sendButton }
}

describe('Tauri agent-session Stop button and working state integration', () => {
  beforeEach(() => {
    mockState.coreCall.mockReset()
    mockState.eventListeners.clear()
    resetAgentSessionRegistryForTests()
  })

  it('transitions Orca composer Stop state on session_state working/idle and dispatches cancel', async () => {
    registerSession(7, UUID, { workspaceId: '1::D:/wt/chat', agent: 'antigravity' })
    mockState.coreCall.mockImplementation(async (method: string) => {
      if (method === 'session.history') {
        return {
          items: [{ item_id: 'item-1', seq: 1, kind: 'user', text: 'halo' }],
          state: 'idle',
          models: [],
          current_model: null,
          effort_values: [],
          current_effort: null
        }
      }
      if (method === 'session.cancel') return { ok: true }
      return null
    })

    const runtime = createTauriRuntimeApi()
    const status = await runtime.getStatus()
    const stopsConversation =
      status.capabilities?.includes(AGENT_SESSION_CONVERSATION_STOP_RUNTIME_CAPABILITY) ?? false
    expect(stopsConversation).toBe(true)

    let sessionState = EMPTY_STRUCTURED_AGENT_SESSION
    const sub = await runtime.subscribe(
      { method: 'agentSession.subscribe', params: { sessionId: UUID } },
      (resp) => {
        if (resp.ok) {
          sessionState = reduceStructuredAgentSession(sessionState, {
            type: 'event',
            event: resp.result as AgentSessionSubscribeEvent
          })
        }
      }
    )

    const cancelCall = () =>
      runtime.call({
        method: 'agentSession.cancel',
        params: {
          envelope: {
            sessionId: UUID,
            clientOperationId: 'op-stop',
            expectedRuntimeFence: sessionState.fence,
            payloadFingerprint: '0'.repeat(64)
          }
        }
      })

    const idleUi = evaluateComposerStop(sessionState, stopsConversation, cancelCall)
    expect(idleUi.stopControl.canStop).toBe(false)
    expect(idleUi.sendButton.sendButtonDisabled).toBe(true)

    for (const cb of mockState.eventListeners.get('session_state') ?? []) {
      cb({ orchestrator_id: 7, state: 'working' })
    }

    const workingUi = evaluateComposerStop(sessionState, stopsConversation, cancelCall)
    expect(sessionState.working).toBe(true)
    expect(workingUi.stopControl.canStop).toBe(true)
    expect(workingUi.sendButton.hasDraft).toBe(false)
    expect(workingUi.sendButton.sendButtonDisabled).toBe(false)

    await workingUi.stopControl.stop()
    expect(mockState.coreCall).toHaveBeenCalledWith('session.cancel', { orchestrator_id: 7 })

    for (const cb of mockState.eventListeners.get('session_state') ?? []) {
      cb({ orchestrator_id: 7, state: 'idle' })
    }

    const settledUi = evaluateComposerStop(sessionState, stopsConversation, cancelCall)
    expect(sessionState.working).toBe(false)
    expect(settledUi.stopControl.canStop).toBe(false)
    expect(settledUi.sendButton.sendButtonDisabled).toBe(true)

    sub.unsubscribe()
  })
})
