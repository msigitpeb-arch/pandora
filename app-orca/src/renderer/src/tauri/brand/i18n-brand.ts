import type { PostProcessorModule } from 'i18next'
import { i18n } from '@/i18n/i18n'
import { advanceTranslationResourceVersion } from '@/i18n/translation-resource-version'

const PROTECTED_SEGMENT_RE = /(`[^`]*`|[a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^\s'"<>`]+)/g
const ORCA_TITLE_RE = /\bOrca\b/g
const ORCA_UPPER_RE = /\bORCA\b/g

export function replaceBrandInTranslation(value: string): string {
  const parts = value.split(PROTECTED_SEGMENT_RE)
  for (let i = 0; i < parts.length; i += 2) {
    parts[i] = parts[i].replace(ORCA_TITLE_RE, 'Pandora').replace(ORCA_UPPER_RE, 'PANDORA')
  }
  return parts.join('')
}

const pandoraBrandPostProcessor: PostProcessorModule = {
  type: 'postProcessor',
  name: 'pandoraBrand',
  process(value: string): string {
    return typeof value === 'string' ? replaceBrandInTranslation(value) : value
  }
}

let installed = false

export function installPandoraI18nBrand(): void {
  if (installed) {
    return
  }
  installed = true

  i18n.use(pandoraBrandPostProcessor)
  const services: object = i18n.services
  const postProcessor =
    'postProcessor' in services
      ? (services.postProcessor as
          | { addPostProcessor?: (mod: PostProcessorModule) => void }
          | undefined)
      : undefined
  postProcessor?.addPostProcessor?.(pandoraBrandPostProcessor)

  const existing = i18n.options.postProcess
  const list = Array.isArray(existing) ? existing : existing ? [existing] : []
  if (!list.includes(pandoraBrandPostProcessor.name)) {
    i18n.options.postProcess = [...list, pandoraBrandPostProcessor.name]
  }
  advanceTranslationResourceVersion()
}
