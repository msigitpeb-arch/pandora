import { describe, expect, it } from 'vitest'
import {
  CONTEXTUAL_TOURS,
  CONTEXTUAL_TOUR_IDS,
  getContextualTour
} from './contextual-tours'
import { FEATURE_INTERACTION_IDS } from '../interactions/feature-interaction-catalog'
import { getFeatureInteractionCategory } from '../interactions/feature-interaction-categories'
import { FEATURE_EDUCATION_CONTEXTUAL_TOUR_IDS } from '../feature-education-telemetry'

describe('settings contextual tours', () => {
  it('registers settings-intro, agents-setup, and orchestration-setup with expected steps and selectors', () => {
    const cases = [
      {
        id: 'settings-intro',
        selectors: [
          '[data-contextual-tour-target="settings-nav-agents"]',
          '[data-contextual-tour-target="settings-nav-orchestration"]',
          '[data-contextual-tour-target="settings-nav-chat"]'
        ]
      },
      {
        id: 'agents-setup',
        selectors: [
          '[data-contextual-tour-target="agents-permissions"]',
          '[data-contextual-tour-target="agents-installed"]'
        ]
      },
      {
        id: 'orchestration-setup',
        selectors: [
          '[data-contextual-tour-target="orchestration-mode"]',
          '[data-contextual-tour-target="orchestration-max-workers"]',
          '[data-contextual-tour-target="orchestration-auto-allow"]'
        ]
      }
    ] as const

    for (const entry of cases) {
      expect(CONTEXTUAL_TOUR_IDS).toContain(entry.id)
      expect(FEATURE_INTERACTION_IDS).toContain(entry.id)
      expect(getFeatureInteractionCategory(entry.id)).toBe('settings')
      expect(FEATURE_EDUCATION_CONTEXTUAL_TOUR_IDS).toContain(entry.id)

      const tour = getContextualTour(entry.id)
      expect(CONTEXTUAL_TOURS.some((item) => item.id === entry.id)).toBe(true)
      expect(tour.steps).toHaveLength(entry.selectors.length)
      expect(tour.steps.map((step) => step.targetSelector)).toEqual(entry.selectors)
    }
  })
})
