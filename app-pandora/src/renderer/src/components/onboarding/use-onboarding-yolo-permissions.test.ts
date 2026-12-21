import { describe, expect, it } from 'vitest'
import { createSafeDefaultSettings } from '@/tauri/api/settings-api'
import { savedYoloPermissions } from './use-onboarding-yolo-permissions'

describe('onboarding yolo permissions default', () => {
  it('starts off when settings are absent or use safe defaults', () => {
    expect(savedYoloPermissions(null)).toBe(false)
    expect(savedYoloPermissions(undefined)).toBe(false)
    expect(savedYoloPermissions(createSafeDefaultSettings())).toBe(false)
  })

  it('returns true only when settings explicitly enable full-access or auto', () => {
    const safe = createSafeDefaultSettings()
    expect(savedYoloPermissions({ ...safe, agentPermissionDefault: 'full-access' })).toBe(true)
    expect(savedYoloPermissions({ ...safe, agentPermissionDefault: 'auto' })).toBe(true)
  })
})
