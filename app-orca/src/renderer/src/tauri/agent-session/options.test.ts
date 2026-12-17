import { describe, expect, it } from 'vitest'
import { buildOptionsResult } from './options'
import type { CoreSessionHistory } from './core-types'

function history(current: string | null): CoreSessionHistory {
  return {
    items: [],
    state: 'idle',
    models: [
      { id: 'sonnet', name: 'Sonnet 5' },
      { id: 'opus', name: 'Opus 5' }
    ],
    current_model: current,
    effort_values: [],
    current_effort: null
  }
}

describe('buildOptionsResult', () => {
  it('selects the listed alias for the resolved model id the CLI reports', () => {
    const result = buildOptionsResult(history('claude-opus-5'))
    expect(result.models.map((m) => m.id)).toEqual(['sonnet', 'opus'])
    expect(result.models.find((m) => m.isDefault)?.id).toBe('opus')
    expect(result.current.model).toBe('opus')
  })

  it('labels an unlisted model with its family and version', () => {
    const result = buildOptionsResult(history('claude-haiku-4-5-20251001'))
    expect(result.models[0]).toMatchObject({ id: 'claude-haiku-4-5-20251001', label: 'Haiku 4.5' })
  })

  it('forwards unavailable to unavailableReason and never sets current.model to an unavailable model', () => {
    const hist: CoreSessionHistory = {
      items: [],
      state: 'idle',
      models: [
        {
          id: 'opus-5-5',
          name: 'Opus 5.5',
          unavailable: 'Update to 2.1.280+ to use Opus 5.5'
        },
        { id: 'sonnet', name: 'Sonnet 5' }
      ],
      current_model: 'opus-5-5',
      effort_values: [],
      current_effort: null
    }
    const result = buildOptionsResult(hist)
    expect(result.models[0]).toMatchObject({
      id: 'opus-5-5',
      unavailableReason: 'Update to 2.1.280+ to use Opus 5.5',
      isDefault: false
    })
    expect(result.current.model).toBeUndefined()
  })
})
