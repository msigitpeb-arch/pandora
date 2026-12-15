import type { PreloadApi } from '../../../../preload/api-types'
import { noopUnsubscribe } from '../../web/preload-api/web-storage'

export const EPHEMERAL_VM_UNAVAILABLE_MESSAGE = 'Virtual machines are unavailable in Pandora.'

function createEphemeralVmReadStubs(): Pick<
  PreloadApi['ephemeralVm'],
  | 'listRecipes'
  | 'listRecipeCatalog'
  | 'listCredentialEnvNames'
  | 'doctor'
  | 'listRuntimes'
  | 'getCleanupCommand'
  | 'listPendingCheckouts'
> {
  return {
    listRecipes: async () => ({ status: 'ok', repoPath: null, recipes: [], diagnostics: [] }),
    listRecipeCatalog: async () => [],
    listCredentialEnvNames: async () => [],
    doctor: async ({ recipeId }) => ({
      recipeId,
      repoPath: '',
      ok: false,
      checks: [
        { id: 'pandora-unavailable', status: 'fail', message: EPHEMERAL_VM_UNAVAILABLE_MESSAGE }
      ]
    }),
    listRuntimes: async () => [],
    getCleanupCommand: async ({ runtimeId }) => ({
      runtimeId,
      command: null,
      payloadJson: '{}',
      cleanupDisabled: true,
      message: EPHEMERAL_VM_UNAVAILABLE_MESSAGE
    }),
    listPendingCheckouts: async () => []
  }
}

function rejectEphemeralVmUnavailable<T>(): Promise<T> {
  return Promise.reject(new Error(EPHEMERAL_VM_UNAVAILABLE_MESSAGE))
}

export function createEphemeralVmStub(): PreloadApi['ephemeralVm'] {
  return {
    ...createEphemeralVmReadStubs(),
    provision: async () => ({
      ok: false,
      stdout: '',
      stderr: '',
      error: EPHEMERAL_VM_UNAVAILABLE_MESSAGE
    }),
    cancelProvision: async () => ({ cancelled: false }),
    onProvisionEvent: () => noopUnsubscribe,
    attachWorkspace: rejectEphemeralVmUnavailable,
    resumeWorkspace: async () => ({ ok: true, runtime: null }),
    suspendWorkspace: async () => ({ ok: true, runtime: null }),
    onRuntimesChanged: () => noopUnsubscribe,
    cleanup: rejectEphemeralVmUnavailable,
    stopCleanup: rejectEphemeralVmUnavailable,
    forgetRuntime: async () => undefined,
    publishPendingCheckouts: () => {},
    onPendingCheckoutsChanged: () => noopUnsubscribe
  }
}
