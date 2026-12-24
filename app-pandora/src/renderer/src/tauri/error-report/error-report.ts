import { invoke } from '@tauri-apps/api/core'
import { sanitizeCrashReportString } from '../../../../shared/crash-reporting/crash-report-redaction'
import { redactString } from '../../../../shared/observability/redactor'
import { readAppVersion } from '../api/app-version'

const MAX_REPORT_LENGTH = 16_000
const MAX_TITLE_LENGTH = 100

export type ErrorReportInput = {
  source: string
  error: unknown
  componentStack?: string | null
}

let appVersion = 'unknown'

/** Read ahead of time: WebKit only allows a clipboard write directly inside the click. */
export async function primeErrorReportVersion(): Promise<void> {
  appVersion = await readAppVersion().catch(() => 'unknown')
}

function redact(text: string): string {
  return sanitizeCrashReportString(redactString(text, 'server'), MAX_REPORT_LENGTH)
}

function describeError(error: unknown): string {
  if (!(error instanceof Error)) {
    return String(error)
  }
  // WebKit stacks leave out the message, Chromium stacks start with it.
  const heading = `${error.name}: ${error.message}`
  const stack = error.stack ?? ''
  const body = stack.includes(error.message) ? stack : `${heading}\n${stack}`.trim()
  return error.cause === undefined ? body : `${body}\nCaused by: ${describeError(error.cause)}`
}

export function formatErrorReport({ source, error, componentStack }: ErrorReportInput): string {
  const details = [describeError(error), componentStack?.trim()].filter(Boolean).join('\n\n')
  return [
    `Pandora ${appVersion}`,
    `Source: ${source}`,
    `Time: ${new Date().toISOString()}`,
    `System: ${navigator.userAgent}`,
    '',
    redact(details)
  ].join('\n')
}

function copyWithSelection(text: string): boolean {
  const previous = document.activeElement
  const area = document.createElement('textarea')
  area.value = text
  area.style.position = 'fixed'
  area.style.opacity = '0'
  // Inside an open dialog, its focus trap would take the selection away from the body.
  const host = previous?.closest('[role="dialog"]') ?? document.body
  host.append(area)
  area.select()
  const copied = document.execCommand('copy')
  area.remove()
  if (previous instanceof HTMLElement) {
    previous.focus()
  }
  return copied
}

async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text)
  } catch (error) {
    if (!copyWithSelection(text)) {
      throw error
    }
  }
}

export async function copyErrorReport(input: ErrorReportInput): Promise<void> {
  await copyText(formatErrorReport(input))
}

/** Copies the full report, since the form URL may only fit part of it, then opens the form. */
export async function openErrorIssue(input: ErrorReportInput): Promise<void> {
  const logs = formatErrorReport(input)
  await copyText(logs).catch((error: unknown) =>
    console.warn('[error-report] clipboard unavailable', error)
  )
  const message = input.error instanceof Error ? input.error.message : String(input.error)
  const title = redact(message).split('\n')[0]?.slice(0, MAX_TITLE_LENGTH) ?? ''
  await invoke('open_issue_report', { title, version: appVersion, logs })
}

export async function openBlankIssue(): Promise<void> {
  const logs = `System: ${navigator.userAgent}`
  await invoke('open_issue_report', { title: '', version: appVersion, logs })
}
