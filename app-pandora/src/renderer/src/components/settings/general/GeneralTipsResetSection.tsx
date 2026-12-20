import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { appStoreActions } from '@/store/actions'
import { SettingsRow } from '../form-controls/SettingsFormControls'
import { SearchableSetting } from '../section-layout/SearchableSetting'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { getGeneralTipsSearchEntry } from './general-search'

export function GeneralTipsResetSection(): React.JSX.Element {
  const t = useTranslate()
  const [resetDone, setResetDone] = useState(false)
  const entry = getGeneralTipsSearchEntry()
  const resetMessage = t('settings.general.tips.resetSuccess', 'Tips will show again.')

  const handleReset = (): void => {
    appStoreActions.resetContextualToursAndTips()
    setResetDone(true)
    toast.success(resetMessage)
  }

  return (
    <SettingsGroup>
      <SearchableSetting
        title={entry.title}
        description={entry.description}
        keywords={entry.keywords}
      >
        <SettingsRow
          label={entry.title}
          description={entry.description}
          control={
            <div className="flex items-center gap-3">
              {resetDone ? (
                <span role="status" className="text-xs text-muted-foreground">
                  {resetMessage}
                </span>
              ) : null}
              <Button type="button" variant="outline" size="sm" onClick={handleReset}>
                {t('settings.general.tips.resetButton', 'Reset tips')}
              </Button>
            </div>
          }
        />
      </SearchableSetting>
    </SettingsGroup>
  )
}
