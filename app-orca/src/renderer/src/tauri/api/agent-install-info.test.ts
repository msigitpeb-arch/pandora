import { describe, expect, it } from 'vitest'
import { formatSyncErrorMessage } from './agent-install-info'

describe('formatSyncErrorMessage', () => {
  it('returns non-empty string errors directly', () => {
    expect(formatSyncErrorMessage('timeout memanggil agent.refresh_models')).toBe(
      'timeout memanggil agent.refresh_models'
    )
  })

  it('returns message from Error instances and message objects', () => {
    expect(formatSyncErrorMessage(new Error('probe failed'))).toBe('probe failed')
    expect(formatSyncErrorMessage({ message: 'ipc error' })).toBe('ipc error')
  })

  it('falls back to generic message for empty or unknown values', () => {
    expect(formatSyncErrorMessage('')).toBe('Failed to sync agent models')
    expect(formatSyncErrorMessage(new Error(''))).toBe('Failed to sync agent models')
    expect(formatSyncErrorMessage(null)).toBe('Failed to sync agent models')
    expect(formatSyncErrorMessage(undefined)).toBe('Failed to sync agent models')
  })
})
