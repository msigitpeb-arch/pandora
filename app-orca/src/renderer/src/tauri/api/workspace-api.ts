import type { PreloadApi } from '../../../../preload/api-types'
import { noopUnsubscribe } from '../../web/preload-api/web-storage'
import { createTauriProjectGroupsApi } from './project-groups-api'
import { createTauriReposApi } from './repos-api'
import { createTauriWorktreesApi } from './worktrees-api'

function createCliStub(): PreloadApi['cli'] {
  return {
    getInstallStatus: async () => ({
      platform: 'win32',
      commandName: 'pandora',
      commandPath: null,
      pathDirectory: null,
      pathConfigured: null,
      launcherPath: null,
      installMethod: null,
      supported: false,
      state: 'unsupported',
      currentTarget: null,
      unsupportedReason: 'platform_not_supported',
      detail: null
    })
  } as Partial<PreloadApi['cli']> as PreloadApi['cli']
}

function createWorkspacePortsStub(): PreloadApi['workspacePorts'] {
  return {
    scan: async () => ({ platform: 'win32', scannedAt: 0, ports: [] }),
    kill: async () => ({ ok: false, reason: 'unavailable' }),
    probePage: async () => ({ kind: 'not-page' }),
    onAdvertisedUrlChanged: () => noopUnsubscribe
  } as Partial<PreloadApi['workspacePorts']> as PreloadApi['workspacePorts']
}

export function createTauriWorkspaceApi(): Pick<
  PreloadApi,
  | 'repos'
  | 'projects'
  | 'projectGroups'
  | 'folderWorkspaces'
  | 'worktrees'
  | 'automations'
  | 'ssh'
  | 'wsl'
  | 'pwsh'
  | 'gitBash'
  | 'cli'
  | 'sharedBotHosts'
  | 'botChanges'
  | 'workspacePorts'
> {
  const repos = createTauriReposApi()
  return {
    repos,
    projects: {
      list: async () => [],
      listHostSetups: async () => []
    } as Partial<PreloadApi['projects']> as PreloadApi['projects'],
    projectGroups: createTauriProjectGroupsApi((args) => repos.update(args)),
    folderWorkspaces: { list: async () => [] } as Partial<PreloadApi['folderWorkspaces']> as PreloadApi['folderWorkspaces'],
    worktrees: createTauriWorktreesApi(),
    automations: {
      list: async () => [],
      listRuns: async () => [],
      onChanged: () => noopUnsubscribe
    } as Partial<PreloadApi['automations']> as PreloadApi['automations'],
    ssh: {
      listTargets: async () => [],
      listRemovedTargetLabels: async () => ({}),
      importConfig: async () => ({ targets: [], repoReadoptions: [] }),
      listPortForwards: async () => [],
      getTargetStatuses: async () => [],
      onTargetStatusChanged: () => noopUnsubscribe,
      onPortForwardsChanged: () => noopUnsubscribe,
      onCredentialRequest: () => noopUnsubscribe,
      onCredentialResolved: () => noopUnsubscribe,
      onStateChanged: () => noopUnsubscribe,
      onTargetRemoved: () => noopUnsubscribe,
      onDetectedPortsChanged: () => noopUnsubscribe
    } as Partial<PreloadApi['ssh']> as PreloadApi['ssh'],
    wsl: {
      isAvailable: async () => false,
      listDistros: async () => [],
      confirmUnregisteredDistro: async () => false,
      resolveMappedDrivePath: async () => null
    },
    pwsh: { isAvailable: async () => false },
    gitBash: { isAvailable: async () => false },
    cli: createCliStub(),
    sharedBotHosts: {
      list: async () => ({ hosts: [], sharing: false }),
      onChanged: () => noopUnsubscribe
    } as Partial<PreloadApi['sharedBotHosts']> as PreloadApi['sharedBotHosts'],
    botChanges: { onChanged: () => noopUnsubscribe } as Partial<PreloadApi['botChanges']> as PreloadApi['botChanges'],
    workspacePorts: createWorkspacePortsStub()
  }
}
