const ALLOWED_PROTOCOLS = new Set(['data:', 'blob:'])
const ALLOWED_HOSTS = new Set(['127.0.0.1', 'localhost', 'tauri.localhost'])

export function isAllowedRequestUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl)
    if (ALLOWED_PROTOCOLS.has(parsed.protocol)) {
      return true
    }
    return ALLOWED_HOSTS.has(parsed.hostname)
  } catch {
    return false
  }
}

export function attachSafetyCollectors(page) {
  const fallbackWarnings = new Set()
  const disallowedRequests = new Set()

  const onConsole = (msg) => {
    const text = msg.text()
    if (text.includes('has no web implementation')) {
      fallbackWarnings.add(text)
    }
  }
  const onRequest = (req) => {
    const url = req.url()
    if (!isAllowedRequestUrl(url)) {
      disallowedRequests.add(`${req.resourceType()}:${url}`)
    }
  }

  page.on('console', onConsole)
  page.on('request', onRequest)

  return {
    get fallbackWarnings() {
      return [...fallbackWarnings]
    },
    get disallowedRequests() {
      return [...disallowedRequests]
    },
    detach() {
      page.off('console', onConsole)
      page.off('request', onRequest)
    }
  }
}

const EXPECTED_SAFE_SETTINGS = [
  ['claudeOAuthUsageEnabled', (v) => v === false, 'false'],
  ['agentPermissionDefault', (v) => v === 'ask', "'ask'"],
  ['agentPermissionOverrides', (v) => isEmptyRecord(v), '{}'],
  ['agentWorkspaceTrustEnabled', (v) => v === false, 'false'],
  ['agentStatusHooksEnabled', (v) => v === false, 'false'],
  ['commitMessageAi', (v) => v?.enabled === false, '{ enabled: false }'],
  ['sourceControlAi', (v) => v?.enabled === false, '{ enabled: false }'],
  ['botsEnabled', (v) => v === false, 'false'],
  ['pluginSystemEnabled', (v) => v === false, 'false'],
  ['browserExtensionsEnabled', (v) => v === false, 'false'],
  ['agentBrowserUseEnabled', (v) => v === false, 'false'],
  ['artifactSharingEnabled', (v) => v === false, 'false'],
  ['antigravityServerAutoUpdateEnabled', (v) => v === false, 'false'],
  ['floatingTerminalEnabled', (v) => v === false, 'false'],
  ['experimentalMobile', (v) => v === false, 'false'],
  ['mobileEmulatorEnabled', (v) => v === false, 'false'],
  ['autoRenameBranchFromWork', (v) => v === false, 'false'],
  ['tabAutoGenerateTitle', (v) => v === false, 'false'],
  ['editorRemoteJsonSchemas', (v) => v === false, 'false'],
  ['geminiCliOAuthEnabled', (v) => v === false, 'false'],
  ['telemetry', (v) => v?.optedIn === false, '{ optedIn: false }'],
  ['nativeChatResumeWorkOnRestart', (v) => v === false, 'false'],
  ['nativeChatAutoContinueAfterUsageLimit', (v) => v === false, 'false'],
  ['nativeChatLinkPreviews', (v) => v === false, 'false'],
  ['nativeChatPermissionMode', (v) => v === 'ask', "'ask'"],
  ['agentStateRulesLiveUpdates', (v) => v === false, 'false'],
  ['codexShareHistoryAcrossAccounts', (v) => v === false, 'false'],
  ['codexManagedAccounts', (v) => Array.isArray(v) && v.length === 0, '[]'],
  ['activeCodexManagedAccountId', (v) => v === null, 'null'],
  ['claudeManagedAccounts', (v) => Array.isArray(v) && v.length === 0, '[]'],
  ['activeClaudeManagedAccountId', (v) => v === null, 'null']
]

function isEmptyRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === 0
}

export async function verifySafeSettingsOnPage(page) {
  const settings = await page.evaluate(() => window.api?.settings?.get?.() ?? null)
  if (!settings || typeof settings !== 'object') {
    return { ok: false, violations: ['window.api.settings.get() returned null/invalid'] }
  }
  const violations = []
  for (const [key, predicate, expected] of EXPECTED_SAFE_SETTINGS) {
    if (!predicate(settings[key])) {
      violations.push(`settings.${key} expected ${expected}, got ${JSON.stringify(settings[key])}`)
    }
  }
  return { ok: violations.length === 0, violations }
}

export function logSafetyAudit(scope, safety) {
  for (const warn of safety.fallbackWarnings) {
    console.error(`[${scope}][fallback-warning] ${warn}`)
  }
  for (const req of safety.disallowedRequests) {
    console.error(`[${scope}][disallowed-request] ${req}`)
  }
  return safety.fallbackWarnings.length === 0 && safety.disallowedRequests.length === 0
}
