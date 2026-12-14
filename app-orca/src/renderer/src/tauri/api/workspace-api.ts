import type { PreloadApi } from '../../../../preload/api-types'
import { noopUnsubscribe } from '../../web/preload-api/web-storage'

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
  return {
    repos: { list: async () => [] } as Partial<PreloadApi['repos']> as PreloadApi['repos'],
    projects: { list: async () => [] } as Partial<PreloadApi['projects']> as PreloadApi['projects'],
    projectGroups: { list: async () => [] } as Partial<PreloadApi['projectGroups']> as PreloadApi['projectGroups'],
    folderWorkspaces: { list: async () => [] } as Partial<PreloadApi['folderWorkspaces']> as PreloadApi['folderWorkspaces'],
    worktrees: { list: async () => [] } as Partial<PreloadApi['worktrees']> as PreloadApi['worktrees'],
    automations: {
      list: async () => [],
      listRuns: async () => [],
      onChanged: () => noopUnsubscribe
    } as Partial<PreloadApi['automations']> as PreloadApi['automations'],
    ssh: {
      listTargets: async () => [],
      listPortForwards: async () => [],
      getTargetStatuses: async () => [],
      onTargetStatusChanged: () => noopUnsubscribe,
      onPortForwardsChanged: () => noopUnsubscribe
    } as Partial<PreloadApi['ssh']> as PreloadApi['ssh'],
    wsl: {
      isAvailable: async () => false,
      listDistros: async () => [],
      confirmUnregisteredDistro: async () => false,
      resolveMappedDrivePath: async () => null
    },
    pwsh: { isAvailable: async () => false },
    gitBash: { isAvailable: async () => false },
    cli: {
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
    } as Partial<PreloadApi['cli']> as PreloadApi['cli'],
    sharedBotHosts: {
      list: async () => ({ hosts: [], sharing: false }),
      onChanged: () => noopUnsubscribe
    } as Partial<PreloadApi['sharedBotHosts']> as PreloadApi['sharedBotHosts'],
    botChanges: { onChanged: () => noopUnsubscribe } as Partial<PreloadApi['botChanges']> as PreloadApi['botChanges'],
    workspacePorts: {
      scan: async () => ({ platform: 'win32', scannedAt: 0, ports: [] }),
      kill: async () => ({ ok: false, reason: 'unavailable' }),
      probePage: async () => ({ kind: 'not-page' }),
      onAdvertisedUrlChanged: () => noopUnsubscribe
    } as Partial<PreloadApi['workspacePorts']> as PreloadApi['workspacePorts']
  }
}
