import { afterEach, describe, expect, it, vi } from 'vitest'
import type { EphemeralVmApi } from '../../../../preload/api/cloud-workspaces/ephemeral-vm-api'
import { withFallback } from '../../web/preload-api/web-fallback-api'
import {
  createEphemeralVmStub,
  EPHEMERAL_VM_UNAVAILABLE_MESSAGE
} from './ephemeral-vm-stub'

const ALL_EPHEMERAL_VM_METHODS: readonly (keyof EphemeralVmApi)[] = [
  'listRecipes',
  'listRecipeCatalog',
  'listCredentialEnvNames',
  'doctor',
  'provision',
  'cancelProvision',
  'onProvisionEvent',
  'listRuntimes',
  'attachWorkspace',
  'resumeWorkspace',
  'suspendWorkspace',
  'onRuntimesChanged',
  'cleanup',
  'stopCleanup',
  'forgetRuntime',
  'getCleanupCommand',
  'publishPendingCheckouts',
  'listPendingCheckouts',
  'onPendingCheckoutsChanged'
]

describe('tauri/api/ephemeral-vm-stub', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('implements every EphemeralVmApi method without hitting web fallback warnings', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const api = withFallback({ ephemeralVm: createEphemeralVmStub() }, [])

    for (const method of ALL_EPHEMERAL_VM_METHODS) {
      expect(typeof api.ephemeralVm[method]).toBe('function')
    }

    expect(await api.ephemeralVm.resumeWorkspace({ workspaceId: 'ws-1' })).toEqual({
      ok: true,
      runtime: null
    })
    expect(await api.ephemeralVm.suspendWorkspace({ workspaceId: 'ws-1' })).toEqual({
      ok: true,
      runtime: null
    })
    expect(await api.ephemeralVm.doctor({ repoId: 'r1', recipeId: 'rec1' })).toEqual({
      recipeId: 'rec1',
      repoPath: '',
      ok: false,
      checks: [
        {
          id: 'pandora-unavailable',
          status: 'fail',
          message: EPHEMERAL_VM_UNAVAILABLE_MESSAGE
        }
      ]
    })
    expect(await api.ephemeralVm.provision({ repoId: 'r1', recipeId: 'rec1' })).toEqual({
      ok: false,
      stdout: '',
      stderr: '',
      error: EPHEMERAL_VM_UNAVAILABLE_MESSAGE
    })
    expect(await api.ephemeralVm.cancelProvision({ provisionId: 'p1' })).toEqual({
      cancelled: false
    })
    expect(await api.ephemeralVm.getCleanupCommand({ runtimeId: 'rt-1' })).toEqual({
      runtimeId: 'rt-1',
      command: null,
      payloadJson: '{}',
      cleanupDisabled: true,
      message: EPHEMERAL_VM_UNAVAILABLE_MESSAGE
    })
    await expect(
      api.ephemeralVm.attachWorkspace({ runtimeId: 'rt-1', workspaceId: 'ws-1' })
    ).rejects.toThrow(EPHEMERAL_VM_UNAVAILABLE_MESSAGE)
    await expect(api.ephemeralVm.cleanup({ runtimeId: 'rt-1' })).rejects.toThrow(
      EPHEMERAL_VM_UNAVAILABLE_MESSAGE
    )
    await expect(api.ephemeralVm.stopCleanup({ runtimeId: 'rt-1' })).rejects.toThrow(
      EPHEMERAL_VM_UNAVAILABLE_MESSAGE
    )
    await expect(api.ephemeralVm.forgetRuntime({ runtimeId: 'rt-1' })).resolves.toBeUndefined()
    expect(warnSpy).not.toHaveBeenCalled()
  })
})
