import { afterEach, expect, it, vi } from 'vitest'
import { getAdvancedPaneSearchEntries } from '@/components/settings/advanced/advanced-search'

afterEach(() => vi.unstubAllGlobals())

it('hides the Orca uninstaller from settings search in Pandora only', () => {
  const upstream = getAdvancedPaneSearchEntries().length
  vi.stubGlobal('__PANDORA_TAURI__', true)
  expect(getAdvancedPaneSearchEntries()).toHaveLength(upstream - 1)
})
