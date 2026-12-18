import { describe, expect, it } from 'vitest'
import { projectStructuredAgentSessionMessages } from '../../../../shared/agent-session/view/structured-agent-session-message-projection'
import { mapSessionItem } from './item-mapping'

describe('agent-session item-mapping', () => {
  it('maps user, agent, and thought items to message bodies', () => {
    const user = mapSessionItem({ item_id: 'item-1', seq: 1, kind: 'user', text: 'halo' }, 1, 100)
    expect(user).toEqual({
      itemId: 'item-1',
      revision: 1,
      sequence: 1,
      observedAt: 100,
      body: { kind: 'message', role: 'user', blocks: [{ type: 'text', text: 'halo' }] }
    })

    const agent = mapSessionItem({ item_id: 'item-2', seq: 2, kind: 'agent', text: 'hai' }, 2, 200)
    expect(agent.body).toEqual({
      kind: 'message',
      role: 'assistant',
      blocks: [{ type: 'text', text: 'hai' }]
    })

    const thought = mapSessionItem(
      { item_id: 'item-3', seq: 3, kind: 'thought', text: 'hmm' },
      1,
      300
    )
    expect(thought.body).toEqual({
      kind: 'message',
      role: 'reasoning',
      blocks: [{ type: 'text', text: 'hmm' }]
    })
  })

  it('maps tool items across statuses and includes detail output', () => {
    const pending = mapSessionItem(
      {
        item_id: 'item-4',
        seq: 4,
        kind: 'tool',
        tool_id: 't-1',
        title: 'Read file',
        tool_kind: 'read',
        status: 'pending'
      },
      1,
      400
    )
    expect(pending.body).toMatchObject({
      kind: 'tool-call',
      name: 'Read file',
      callId: 't-1',
      state: 'running'
    })

    const inProg = mapSessionItem(
      {
        item_id: 'item-4',
        seq: 4,
        kind: 'tool',
        tool_id: 't-1',
        title: 'Read file',
        tool_kind: 'read',
        status: 'in_progress'
      },
      2,
      410
    )
    expect(inProg.body).toMatchObject({ kind: 'tool-call', state: 'running' })

    const completed = mapSessionItem(
      {
        item_id: 'item-4',
        seq: 4,
        kind: 'tool',
        tool_id: 't-1',
        title: 'Read file',
        tool_kind: 'read',
        status: 'completed',
        detail: 'ok content'
      },
      3,
      420
    )
    expect(completed.body).toMatchObject({
      kind: 'tool-call',
      state: 'completed',
      output: { head: 'ok content', byteLength: 10, truncated: false }
    })

    const failed = mapSessionItem(
      {
        item_id: 'item-5',
        seq: 5,
        kind: 'tool',
        tool_id: 't-2',
        title: 'Run cmd',
        tool_kind: 'exec',
        status: 'failed',
        detail: 'exit 1'
      },
      1,
      430
    )
    expect(failed.body).toMatchObject({ kind: 'tool-call', state: 'failed' })
  })

  it('maps permission items, option intents, and resolutions', () => {
    const pending = mapSessionItem(
      {
        item_id: 'item-6',
        seq: 6,
        kind: 'permission',
        request_id: 'req-1',
        title: 'Allow bash?',
        options: [
          { id: 'o1', name: 'Allow once', kind: 'allow_once' },
          { id: 'o2', name: 'Always', kind: 'allow_always' },
          { id: 'o3', name: 'Deny', kind: 'reject_once' },
          { id: 'o4', name: 'Never', kind: 'reject_always' }
        ],
        status: 'pending'
      },
      1,
      500
    )
    expect(pending.body).toEqual({
      kind: 'approval',
      title: 'Allow bash?',
      detail: null,
      options: [
        { id: 'o1', label: 'Allow once', intent: 'allow_once' },
        { id: 'o2', label: 'Always', intent: 'allow_always' },
        { id: 'o3', label: 'Deny', intent: 'reject_once' },
        { id: 'o4', label: 'Never', intent: 'reject_always' }
      ],
      resolution: { state: 'pending', selectedOptionId: null, resolvedBy: null, resolvedAt: null }
    })

    const resolved = mapSessionItem(
      {
        item_id: 'item-6',
        seq: 6,
        kind: 'permission',
        request_id: 'req-1',
        title: 'Allow bash?',
        options: [{ id: 'o1', name: 'Allow once', kind: 'allow_once' }],
        status: 'allowed',
        chosen: 'o1'
      },
      2,
      550
    )
    expect(resolved.body).toMatchObject({
      kind: 'approval',
      resolution: { state: 'resolved', selectedOptionId: 'o1', resolvedAt: 550 }
    })

    const cancelled = mapSessionItem(
      {
        item_id: 'item-6',
        seq: 6,
        kind: 'permission',
        request_id: 'req-1',
        title: 'Allow bash?',
        options: [],
        status: 'cancelled'
      },
      3,
      560
    )
    expect(cancelled.body).toMatchObject({
      kind: 'approval',
      resolution: { state: 'cancelled', selectedOptionId: null, resolvedAt: 560 }
    })
  })

  it('maps turn_end, error, exited, agent_switch, and plan items', () => {
    const turnEnd = mapSessionItem(
      { item_id: 'item-7', seq: 7, kind: 'turn_end', stop_reason: 'end_turn', duration_ms: 1200 },
      1,
      600
    )
    expect(turnEnd.body).toEqual({
      kind: 'turn',
      turnId: 'item-7',
      state: 'completed',
      durationMs: 1200,
      completedAt: 600
    })

    const error = mapSessionItem(
      { item_id: 'item-8', seq: 8, kind: 'error', message: 'Quota exceeded' },
      1,
      700
    )
    expect(error.body).toMatchObject({
      kind: 'status',
      tone: 'error',
      failure: {
        kind: 'providerResponseFailed',
        detail: { text: 'Quota exceeded', audience: 'person' }
      }
    })

    const exited = mapSessionItem({ item_id: 'item-9', seq: 9, kind: 'exited', code: 1 }, 1, 800)
    expect(exited.body).toEqual({ kind: 'status', text: 'Agent exited (code 1).' })

    const switched = mapSessionItem(
      {
        item_id: 'item-10',
        seq: 10,
        kind: 'agent_switch',
        from: 'agy',
        to: 'opencode',
        to_model: 'opencode/big-pickle'
      },
      1,
      900
    )
    expect(switched.body).toEqual({
      kind: 'status',
      presentation: 'harness-switched',
      text: 'Switched from antigravity to opencode',
      harnessSwitch: {
        fromAgent: 'antigravity',
        toAgent: 'opencode',
        toModel: 'opencode/big-pickle'
      }
    })

    const status = mapSessionItem(
      {
        item_id: 'item-10b',
        seq: 11,
        kind: 'status',
        text: "OpenCode didn't accept model missing. Using Big Pickle instead."
      },
      1,
      950
    )
    expect(status.body).toEqual({
      kind: 'status',
      text: "OpenCode didn't accept model missing. Using Big Pickle instead."
    })

    const plan = mapSessionItem(
      {
        item_id: 'item-11',
        seq: 11,
        kind: 'plan',
        entries: [{ content: 'Step 1', status: 'in_progress' }]
      },
      1,
      1000
    )
    expect(plan.body).toEqual({ kind: 'status', text: '[in_progress] Step 1' })
  })

  it('deduplicates streamed user item with matching client_message_id against optimistic echo', () => {
    const rendered = mapSessionItem(
      {
        item_id: 'item-1',
        seq: 1,
        kind: 'user',
        text: 'halo',
        client_message_id: 'op-123'
      },
      1,
      100
    )
    expect(rendered.itemId).toBe('orca:op-123')

    const messages = projectStructuredAgentSessionMessages(
      [rendered],
      [
        {
          clientMessageId: 'op-123',
          body: { kind: 'message', role: 'user', blocks: [{ type: 'text', text: 'halo' }] },
          queuedAt: 90,
          phase: 'sending'
        }
      ],
      []
    )
    expect(messages).toHaveLength(1)
    expect(messages[0]?.id).toBe('orca:op-123')
  })

  it('maps codex tool kinds and Allow for session (allow_always) permission option', () => {
    for (const toolKind of ['execute', 'edit', 'mcp', 'search'] as const) {
      const tool = mapSessionItem(
        {
          item_id: `tool-${toolKind}`,
          seq: 1,
          kind: 'tool',
          tool_id: `call-${toolKind}`,
          title: `Tool ${toolKind}`,
          tool_kind: toolKind,
          status: 'completed'
        },
        1,
        100
      )
      expect(tool.body).toMatchObject({
        kind: 'tool-call',
        name: `Tool ${toolKind}`,
        input: { kind: toolKind },
        state: 'completed'
      })
    }

    const sessionAllow = mapSessionItem(
      {
        item_id: 'item-perm-session',
        seq: 2,
        kind: 'permission',
        request_id: 'req-session',
        title: 'Run command?',
        options: [
          { id: 'allow-once', name: 'Allow once', kind: 'allow_once' },
          { id: 'allow-session', name: 'Allow for session', kind: 'allow_always' },
          { id: 'reject-once', name: 'Decline', kind: 'reject_once' }
        ],
        status: 'allowed',
        chosen: 'allow-session'
      },
      1,
      200
    )
    expect(sessionAllow.body).toEqual({
      kind: 'approval',
      title: 'Run command?',
      detail: null,
      options: [
        { id: 'allow-once', label: 'Allow once', intent: 'allow_once' },
        { id: 'allow-session', label: 'Allow for session', intent: 'allow_always' },
        { id: 'reject-once', label: 'Decline', intent: 'reject_once' }
      ],
      resolution: {
        state: 'resolved',
        selectedOptionId: 'allow-session',
        resolvedBy: 'local',
        resolvedAt: 200
      }
    })
  })
})
