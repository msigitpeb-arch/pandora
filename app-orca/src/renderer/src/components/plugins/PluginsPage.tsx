import { RailPage, RailPageBody } from '@/components/rail-page/RailPage'
import { RailPageHeader } from '@/components/rail-page/RailPageHeader'
import { useAppStore } from '@/store/index'
import { appStoreActions } from '@/store/actions'
import { getPandoraUnavailableFeature } from '@/tauri/feature-availability'
import { PandoraUnavailableNotice } from '@/tauri/PandoraUnavailableNotice'
import { PluginsSettingsSection } from './list/PluginsSettingsSection'

/** The app rail's Plugins page: Settings > Plugins' content in the rail-page frame. */
export default function PluginsPage(): React.JSX.Element | null {
  const settings = useAppStore((s) => s.settings)
  const updateSettingsOrThrow = appStoreActions.updateSettingsOrThrow
  const closePluginsPage = appStoreActions.closePluginsPage
  const unavailable = getPandoraUnavailableFeature('plugins')
  if (unavailable) {
    return (
      <RailPage as="main" aria-label="Plugins" data-plugins-page="">
        <RailPageHeader
          title="Plugins"
          close={{
            label: 'Close plugins',
            tooltip: 'Close · Esc',
            onClose: closePluginsPage
          }}
        />
        <RailPageBody>
          <PandoraUnavailableNotice feature={unavailable} variant="panel" />
        </RailPageBody>
      </RailPage>
    )
  }
  if (!settings) {
    return null
  }
  return (
    <PluginsSettingsSection
      mounted
      settings={settings}
      updateSettings={updateSettingsOrThrow}
      railPage={{ onClose: closePluginsPage }}
    />
  )
}
