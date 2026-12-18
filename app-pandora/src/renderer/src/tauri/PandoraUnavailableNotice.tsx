import type React from 'react'
import { SettingsGroup } from '@/components/settings/section-layout/SettingsGroup'
import type { PandoraUnavailableFeatureInfo } from './feature-availability'

export function PandoraUnavailableNotice({
  feature,
  variant = 'settings'
}: {
  feature: PandoraUnavailableFeatureInfo
  variant?: 'settings' | 'panel' | 'sidebar'
}): React.JSX.Element {
  if (variant === 'sidebar') {
    return (
      <div
        data-pandora-unavailable={feature.id}
        className="mx-2 rounded-lg border border-border/60 bg-card/40 p-3"
      >
        <p className="text-xs font-medium text-foreground">{feature.title}</p>
        <p className="mt-1 text-[11px] text-muted-foreground">{feature.description}</p>
      </div>
    )
  }

  if (variant === 'panel') {
    return (
      <div
        data-pandora-unavailable={feature.id}
        className="flex flex-1 items-center justify-center px-4 py-10 text-center"
      >
        <div className="max-w-md space-y-1.5">
          <p className="text-sm font-medium text-foreground">{feature.title}</p>
          <p className="text-xs text-muted-foreground">{feature.description}</p>
        </div>
      </div>
    )
  }

  return (
    <div data-pandora-unavailable={feature.id}>
      <SettingsGroup bodyClassName="py-4">
        <p className="text-sm font-medium text-foreground">{feature.title}</p>
        <p className="mt-1 text-xs text-muted-foreground">{feature.description}</p>
      </SettingsGroup>
    </div>
  )
}
