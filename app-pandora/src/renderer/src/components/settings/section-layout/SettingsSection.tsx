import { Badge } from '@/components/ui/badge'
import { getPandoraUnavailableFeature } from '@/tauri/feature-availability'
import { PandoraUnavailableNotice } from '@/tauri/PandoraUnavailableNotice'
import { SettingsBackButton } from '../navigation/SettingsBackButton'
import type React from 'react'
import { createContext, useContext } from 'react'
import { cn } from '@/lib/class-names'
import { useAppStore } from '../../../store/index'
import type { SettingsSearchEntry } from '../search/settings-search'
import { matchesSettingsSearch } from '../search/settings-search'
import { SettingsSectionSearchProvider } from './settings-section-search-context'

// Share active section through context to avoid threading it through every section call.
const ActiveSettingsSectionContext = createContext<string | null>(null)

export const ActiveSettingsSectionProvider = ActiveSettingsSectionContext.Provider

type SettingsSectionProps = {
  id: string
  title: React.ReactNode
  description?: React.ReactNode
  searchEntries?: SettingsSearchEntry[]
  children?: React.ReactNode
  className?: string
  bodyClassName?: string
  back?: React.ComponentProps<typeof SettingsBackButton>
  badge?: string
  badgeAccessory?: React.ReactNode
  forceVisible?: boolean
  /** Mount only the selected section, even when search lists several matches. */
  isActive?: boolean
  /** Header-scoped actions, such as Import from Ghostty. */
  headerAction?: React.ReactNode
  fullWidthDescriptionOnNarrow?: boolean
  /** Drops the title block while the body shows its own page header (a plugin's page). */
  hideHeader?: boolean
  /** Click handler on the section title — the hook for hidden staff
   *  affordances (Option-click reveals), mirroring the Updates header. */
  onTitleClick?: (event: React.MouseEvent<HTMLHeadingElement>) => void
}

function resolveSettingsSectionProps(
  id: string,
  props: Pick<
    SettingsSectionProps,
    'title' | 'description' | 'hideHeader' | 'badge' | 'badgeAccessory' | 'headerAction'
  >
) {
  const unavailableFeature = getPandoraUnavailableFeature(id)
  if (!unavailableFeature) {
    return { unavailableFeature: null, ...props }
  }
  return {
    unavailableFeature,
    title: unavailableFeature.settingsTitle ?? props.title,
    description:
      unavailableFeature.settingsDescription === null
        ? undefined
        : (unavailableFeature.settingsDescription ?? props.description),
    hideHeader: false,
    badge: undefined,
    badgeAccessory: unavailableFeature.badge ? (
      <Badge variant="comingSoon">{unavailableFeature.badge}</Badge>
    ) : undefined,
    headerAction: undefined
  }
}

export function SettingsSection({
  id,
  title,
  description,
  searchEntries,
  children,
  className,
  bodyClassName,
  back,
  badge,
  badgeAccessory,
  forceVisible = false,
  isActive,
  headerAction,
  fullWidthDescriptionOnNarrow = false,
  hideHeader = false,
  onTitleClick
}: SettingsSectionProps): React.JSX.Element | null {
  const query = useAppStore((state) => state.settingsSearchQuery)
  const activeFromContext = useContext(ActiveSettingsSectionContext)
  const sectionIsActive = isActive ?? activeFromContext === id
  const hasQuery = query.trim() !== ''
  const matchesQuery = !searchEntries || matchesSettingsSearch(query, searchEntries)
  if (!forceVisible) {
    if (hasQuery) {
      if (!sectionIsActive || !matchesQuery) {
        return null
      }
    } else if (!sectionIsActive) {
      return null
    }
  }

  const {
    unavailableFeature,
    title: resolvedTitle,
    description: resolvedDescription,
    hideHeader: resolvedHideHeader,
    badge: resolvedBadge,
    badgeAccessory: resolvedBadgeAccessory,
    headerAction: resolvedHeaderAction
  } = resolveSettingsSectionProps(id, {
    title,
    description,
    hideHeader,
    badge,
    badgeAccessory,
    headerAction
  })

  const heading = (
    <h2
      className={cn(
        'flex min-w-0 flex-wrap items-center gap-2 text-2xl font-semibold leading-tight wrap-anywhere text-foreground',
        fullWidthDescriptionOnNarrow &&
          '@max-lg/settings-section:text-xl @max-xs/settings-section:text-settings-heading @max-[14rem]/settings-section:text-sm wrap-anywhere'
      )}
      onClick={onTitleClick}
    >
      {resolvedTitle}
      {resolvedBadge ? (
        <span className="text-2xs font-normal text-muted-foreground">{resolvedBadge}</span>
      ) : null}
      {resolvedBadgeAccessory}
    </h2>
  )
  return (
    <section
      id={id}
      data-settings-section={id}
      className={cn(
        'scroll-mt-8 space-y-6',
        fullWidthDescriptionOnNarrow && '@container/settings-section',
        className
      )}
    >
      <div
        hidden={resolvedHideHeader}
        className={cn(
          // Spacing alone sets the page header off; it sits farther from the body than groups sit apart.
          'flex flex-wrap items-start justify-between gap-x-4 gap-y-3',
          fullWidthDescriptionOnNarrow &&
            '@max-lg/settings-section:grid @max-lg/settings-section:grid-cols-[minmax(0,1fr)_auto] @max-lg/settings-section:gap-2 @max-xs/settings-section:gap-x-1'
        )}
      >
        <div
          className={cn(
            'min-w-0 flex-1',
            resolvedHeaderAction && 'basis-56',
            fullWidthDescriptionOnNarrow
              ? '@max-lg/settings-section:contents @lg/settings-section:space-y-1'
              : 'space-y-1'
          )}
        >
          {back ? (
            <div className="flex min-w-0 items-center gap-2">
              <SettingsBackButton {...back} />
              {heading}
            </div>
          ) : (
            heading
          )}
          {resolvedDescription ? (
            <p
              className={cn(
                'max-w-3xl text-sm leading-5 wrap-anywhere text-muted-foreground',
                fullWidthDescriptionOnNarrow &&
                  '@max-lg/settings-section:col-span-2 @max-lg/settings-section:row-start-2 @max-xs/settings-section:text-settings-detail'
              )}
            >
              {resolvedDescription}
            </p>
          ) : null}
        </div>
        {resolvedHeaderAction ? (
          <div
            className={cn(
              'max-w-full shrink-0',
              fullWidthDescriptionOnNarrow &&
                '@max-lg/settings-section:col-start-2 @max-lg/settings-section:row-start-1'
            )}
          >
            {resolvedHeaderAction}
          </div>
        ) : null}
      </div>
      {/* Panes are built from SettingsGroup cards; the body draws no card of its own. */}
      <div className={cn('flex flex-col gap-10', bodyClassName)}>
        <SettingsSectionSearchProvider entries={searchEntries}>
          {unavailableFeature ? (
            <PandoraUnavailableNotice feature={unavailableFeature} variant="settings" />
          ) : (
            children
          )}
        </SettingsSectionSearchProvider>
      </div>
    </section>
  )
}
