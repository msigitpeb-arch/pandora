import { describe, expect, it } from 'vitest'
import { groupModelsByFamily } from './agent-picker-model-families'

const rows = (labels: string[]) => labels.map((label) => ({ label }))

describe('groupModelsByFamily', () => {
  it('groups multi-member families at first appearance and leaves singletons unheaded', () => {
    const result = groupModelsByFamily(
      rows(['Sonnet 5', 'Fable 5', 'Opus 5', 'Haiku 4.5', 'Fable 5.1', 'Opus 5.5'])
    )
    expect(result).toEqual([
      { rows: [{ label: 'Sonnet 5' }] },
      { family: 'Fable', rows: [{ label: 'Fable 5' }, { label: 'Fable 5.1' }] },
      { family: 'Opus', rows: [{ label: 'Opus 5' }, { label: 'Opus 5.5' }] },
      { rows: [{ label: 'Haiku 4.5' }] }
    ])
  })

  it('extracts multi-word family keys ignoring version numbers', () => {
    const result = groupModelsByFamily(
      rows([
        'Gemini 4 Neon',
        'Gemini 4 Hydrogen',
        'Gemini 4.1 Hydrogen',
        'Orchestrator (Neon)'
      ])
    )
    expect(result).toEqual([
      { rows: [{ label: 'Gemini 4 Neon' }] },
      {
        family: 'Gemini Hydrogen',
        rows: [{ label: 'Gemini 4 Hydrogen' }, { label: 'Gemini 4.1 Hydrogen' }]
      },
      { rows: [{ label: 'Orchestrator (Neon)' }] }
    ])
  })

  it('emits no headings when every label belongs to a different family', () => {
    const result = groupModelsByFamily(rows(['Sonnet 5', 'Opus 5', 'Haiku 4.5']))
    expect(result).toEqual([
      { rows: [{ label: 'Sonnet 5' }, { label: 'Opus 5' }, { label: 'Haiku 4.5' }] }
    ])
    expect(result.every((section) => section.family === undefined)).toBe(true)
  })
})
