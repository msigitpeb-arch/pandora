import { describe, expect, it } from 'vitest'
import { agentSignInCommand } from './agent-sign-in-hint'

describe('agentSignInCommand', () => {
  it('maps official CLI agents to their sign-in commands', () => {
    expect(agentSignInCommand('claude')).toBe('claude')
    expect(agentSignInCommand('codex')).toBe('codex login')
    expect(agentSignInCommand('gemini')).toBe('gemini')
    expect(agentSignInCommand('opencode')).toBe('opencode auth login')
    expect(agentSignInCommand('antigravity')).toBe('agy')
  })

  it('returns null for unknown or prototype property ids', () => {
    expect(agentSignInCommand('grok')).toBeNull()
    expect(agentSignInCommand('unknown')).toBeNull()
    expect(agentSignInCommand('')).toBeNull()
    expect(agentSignInCommand('toString')).toBeNull()
  })
})
