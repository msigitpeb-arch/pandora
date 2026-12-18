export const PANDORA_UNAVAILABLE_TITLE = 'Not available in Pandora yet'
export const PANDORA_COMING_SOON_BADGE = 'Coming soon'

export type PandoraUnavailableKind = 'coming-soon' | 'policy'

export type PandoraUnavailableFeatureId =
  | 'bots'
  | 'plugins'
  | 'browser'
  | 'ssh'
  | 'servers'
  | 'mobile-emulator'
  | 'mobile'
  | 'virtual-machines'
  | 'integrations'
  | 'tasks'
  | 'linear'
  | 'hosted-review'
  | 'accounts'
  | 'orca-account'
  | 'computer-use'

export type PandoraUnavailableFeatureInfo = {
  id: PandoraUnavailableFeatureId
  kind: PandoraUnavailableKind
  title: string
  description: string
  badge: string | null
  settingsTitle?: string
  settingsDescription?: string | null
}

function comingSoon(input: {
  id: PandoraUnavailableFeatureId
  description: string
  settingsTitle?: string
  settingsDescription?: string
}): PandoraUnavailableFeatureInfo {
  return {
    ...input,
    kind: 'coming-soon',
    title: PANDORA_UNAVAILABLE_TITLE,
    badge: PANDORA_COMING_SOON_BADGE
  }
}

const FEATURE_LIST: readonly PandoraUnavailableFeatureInfo[] = [
  comingSoon({
    id: 'bots',
    description: 'Bots and scheduled teammates will arrive in a later Pandora release.'
  }),
  comingSoon({
    id: 'plugins',
    description: 'Plugins and extensions will arrive in a later Pandora release.',
    settingsDescription: 'Install and manage Pandora plugins.'
  }),
  comingSoon({
    id: 'browser',
    description: 'Managed browser tabs will arrive in a later Pandora release.'
  }),
  comingSoon({
    id: 'ssh',
    description: 'SSH and WSL hosts will arrive in a later Pandora release.'
  }),
  comingSoon({
    id: 'servers',
    description: 'Remote hosts and WSL server pairing will arrive in a later Pandora release.',
    settingsTitle: 'Remote Servers',
    settingsDescription: 'Work on another machine from here.'
  }),
  comingSoon({
    id: 'mobile-emulator',
    description: 'Mobile emulator tabs will arrive in a later Pandora release.',
    settingsDescription: 'Configure mobile emulator support for coding agents.'
  }),
  comingSoon({
    id: 'mobile',
    description: 'Pandora Mobile companion pairing will arrive in a later Pandora release.'
  }),
  comingSoon({
    id: 'virtual-machines',
    description: 'Virtual machine environments will arrive in a later Pandora release.'
  }),
  comingSoon({
    id: 'integrations',
    description:
      'GitHub, GitLab, Linear, Jira, and Bitbucket integrations will arrive in a later Pandora release.'
  }),
  comingSoon({
    id: 'tasks',
    description:
      'GitHub, GitLab, Linear, and Jira task sources will arrive in a later Pandora release.'
  }),
  comingSoon({
    id: 'linear',
    description: 'Linear integration will arrive in a later Pandora release.',
    settingsDescription: 'Linear setup and agent workflow.'
  }),
  comingSoon({
    id: 'hosted-review',
    description: 'Hosted pull request reviews and checks will arrive in a later Pandora release.'
  }),
  {
    id: 'accounts',
    kind: 'policy',
    title: 'Signed in through official CLIs',
    description:
      'Pandora runs the official CLIs and never stores provider logins. Sign in with claude, codex, agy, or gemini in a terminal.',
    badge: null,
    settingsDescription: null
  },
  {
    id: 'orca-account',
    kind: 'policy',
    title: 'Local-only by design',
    description: 'Pandora has no cloud account. Everything runs on this computer.',
    badge: null,
    settingsTitle: 'Pandora Account',
    settingsDescription: null
  },
  comingSoon({
    id: 'computer-use',
    description: 'Computer Use is unavailable in Pandora yet.'
  })
]

const FEATURE_BY_ID: ReadonlyMap<string, PandoraUnavailableFeatureInfo> = new Map(
  FEATURE_LIST.map((item) => [item.id, item])
)

export const PANDORA_UNAVAILABLE_FEATURE_IDS: readonly PandoraUnavailableFeatureId[] =
  FEATURE_LIST.map((item) => item.id)

export function isPandoraTauriRuntime(): boolean {
  return (globalThis as { __PANDORA_TAURI__?: unknown }).__PANDORA_TAURI__ === true
}

export function getPandoraUnavailableFeature(
  id: string,
  isTauri: boolean = isPandoraTauriRuntime()
): PandoraUnavailableFeatureInfo | null {
  if (!isTauri) {
    return null
  }
  return FEATURE_BY_ID.get(id) ?? null
}

export function isPandoraUnavailableFeature(
  id: string,
  isTauri: boolean = isPandoraTauriRuntime()
): boolean {
  return getPandoraUnavailableFeature(id, isTauri) !== null
}

export function pandoraUnavailableReason(
  id: string,
  isTauri: boolean = isPandoraTauriRuntime()
): string | null {
  const info = getPandoraUnavailableFeature(id, isTauri)
  return info ? info.description : null
}

export function listPandoraUnavailableFeatures(
  isTauri: boolean = isPandoraTauriRuntime()
): readonly PandoraUnavailableFeatureInfo[] {
  return isTauri ? FEATURE_LIST : []
}
