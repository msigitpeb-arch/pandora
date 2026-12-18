import type { PreloadApi } from '../../../../preload/api-types'
import {
  createDefaultLocalOrcaProfile,
  DEFAULT_LOCAL_ORCA_PROFILE_ID,
  type OrcaProfileAuthStatus
} from '../../../../shared/orca-profiles/orca-profiles'
import { noopUnsubscribe } from '../../web/preload-api/web-storage'

const CLOUD_UNAVAILABLE_MSG = 'Layanan cloud tidak tersedia di Pandora.'

function createUnconfiguredAuthStatus(): OrcaProfileAuthStatus {
  return {
    activeProfileId: DEFAULT_LOCAL_ORCA_PROFILE_ID,
    configured: false,
    state: 'unconfigured',
    persistence: 'none'
  }
}

function createOrcaProfilesStub(): PreloadApi['orcaProfiles'] {
  const profile = createDefaultLocalOrcaProfile(0)
  const listState = () => ({ activeProfileId: DEFAULT_LOCAL_ORCA_PROFILE_ID, profiles: [profile] })
  return {
    initialManagedDevice: false,
    list: async () => ({ ...listState(), multiProfileUi: false }),
    authStatus: async () => createUnconfiguredAuthStatus(),
    onAuthStatusChanged: () => noopUnsubscribe,
    createLocal: async () => ({ ...listState(), profile }),
    createCloudLinked: async () => ({ status: 'unconfigured', auth: createUnconfiguredAuthStatus() }),
    switchProfile: async () => ({ status: 'already-active' }),
    transferProject: async () => ({
      status: 'duplicate-target',
      sourceProfileId: DEFAULT_LOCAL_ORCA_PROFILE_ID,
      targetProfileId: DEFAULT_LOCAL_ORCA_PROFILE_ID,
      sourceRepoId: '',
      duplicateRepoId: ''
    }),
    findProjectProfiles: async () => ({ projects: [] }),
    connectCurrent: async () => ({ status: 'unconfigured', auth: createUnconfiguredAuthStatus() }),
    signInProgress: async () => null,
    onSignInProgressChanged: () => noopUnsubscribe,
    cancelSignIn: async () => undefined,
    refreshAuth: async () => ({ status: 'unconfigured', auth: createUnconfiguredAuthStatus() }),
    signOutCurrent: async () => ({
      status: 'signed-out',
      auth: createUnconfiguredAuthStatus(),
      ...listState()
    }),
    selectOrg: async () => ({ status: 'unconfigured', auth: createUnconfiguredAuthStatus() }),
    openCloudConsole: async () => ({ status: 'unconfigured' }),
    accountDeletionPreview: async () => ({ status: 'unconfigured' }),
    accountDeletionStart: async () => ({ status: 'failed', error: CLOUD_UNAVAILABLE_MSG })
  }
}

function createOauthLoopbackStub(): NonNullable<PreloadApi['oauthLoopback']> {
  return {
    open: async () => null,
    arm: async () => false,
    wait: async () => ({ status: 'ended' }),
    finish: async () => undefined,
    cancel: async () => undefined
  }
}

function createGoogleSetupStub(): PreloadApi['googleSetup'] {
  const unavailable = { ok: false as const, message: 'Google setup tidak tersedia di Pandora.' }
  return {
    pickClientFile: async () => unavailable,
    saveAppFile: async () => false,
    watchDownloads: async () => ({ ...unavailable, unwatchable: true }),
    stopWatchingDownloads: async () => undefined,
    findDownloadedKey: async () => null
  }
}

export function createTauriCloudUnsupportedApi(): Pick<
  PreloadApi,
  'orcaProfiles' | 'oauthLoopback' | 'googleSetup' | 'slackHandOff' | 'bitbucket' | 'aiVault'
> {
  return {
    orcaProfiles: createOrcaProfilesStub(),
    oauthLoopback: createOauthLoopbackStub(),
    googleSetup: createGoogleSetupStub(),
    slackHandOff: {
      redeem: async () => ({
        ok: false,
        error: 'slack_unavailable',
        detail: 'Slack hand-off tidak tersedia di Pandora.'
      })
    },
    bitbucket: {
      connect: async () => ({ ok: false, error: 'Integrasi Bitbucket tidak tersedia di Pandora.' }),
      disconnect: async () => undefined,
      status: async () => ({
        configured: false,
        credentialProtection: null,
        source: 'none',
        account: null,
        authMode: null,
        email: null,
        baseUrl: null
      })
    },
    aiVault: {
      resolveSessionTitles: async () => ({ titles: [] })
    } as Partial<PreloadApi['aiVault']> as PreloadApi['aiVault']
  }
}
