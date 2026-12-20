import { describe, expect, it } from 'vitest'
import {
  CONTEXTUAL_TOUR_IDS,
  getContextualTour
} from '../../../../shared/feature-education/contextual-tours/contextual-tours'
import { getContextualTourRequestDecision } from './contextual-tour-gate'
import { getLocalizedContextualTourStepCopy } from './contextual-tour-step-copy'

describe('chat-mode-intro tour', () => {
  it('registers chat-mode-intro with one step and Got it action', () => {
    expect(CONTEXTUAL_TOUR_IDS).toContain('chat-mode-intro')

    const tour = getContextualTour('chat-mode-intro')
    expect(tour.steps).toHaveLength(1)
    expect(tour.steps[0]).toMatchObject({
      id: 'chat-mode-intro-step',
      title: 'Chatting with an agent',
      targetSelector: '[data-contextual-tour-target="chat-composer"]',
      primaryAction: { kind: 'complete', label: 'Got it' }
    })

    const copy = getLocalizedContextualTourStepCopy('chat-mode-intro-step')
    expect(copy).toEqual({
      title: 'Chatting with an agent',
      body: "Chat runs the official agent CLI you are signed in to, so it uses your own plan and limits. Commands and file edits ask for approval unless you give the agent Full access in Settings > Agents. For Claude, Anthropic's terms for your plan apply. Turn chat off per agent in Settings > Chat UI.",
      primaryActionLabel: 'Got it'
    })
  })

  it('auto-starts once and stays blocked once marked seen', () => {
    const tour = getContextualTour('chat-mode-intro')
    const baseArgs = {
      tour,
      persistedUIReady: true,
      autoEligible: true,
      onboardingVisible: false,
      progressBlocked: false,
      sessionConsumed: false,
      activeTourId: null,
      activeModal: 'none',
      blockingSurfaceVisible: false,
      targetExists: () => true
    }

    expect(
      getContextualTourRequestDecision({
        ...baseArgs,
        seenIds: []
      })
    ).toEqual({ kind: 'start', stepIndex: 0 })

    expect(
      getContextualTourRequestDecision({
        ...baseArgs,
        seenIds: ['chat-mode-intro']
      })
    ).toEqual({ kind: 'blocked', reason: 'seen' })
  })
})
