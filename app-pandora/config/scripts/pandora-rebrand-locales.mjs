import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url))
const APP_ORCA_ROOT = resolve(SCRIPT_DIR, '../..')
const I18N_DIR = join(APP_ORCA_ROOT, 'src/renderer/src/i18n')
const LOCALES_DIR = join(I18N_DIR, 'locales')
const RUNTIME_REQUIRED_PATH = join(I18N_DIR, 'en-runtime-required.json')

const REBRAND_PATTERN =
  /(<cmd>[\s\S]*?<\/cmd>|`[^`]*`|https?:\/\/\S+)|(?<![\p{Script=Latin}\p{N}_])(Orca|ORCA)(?![\p{Script=Latin}\p{N}_])/gu

const CHECK_PATTERN =
  /(<cmd>[\s\S]*?<\/cmd>|`[^`]*`|https?:\/\/\S+)|(\b(?:Orca|ORCA)\b|(?<![\p{Script=Latin}\p{N}_])(?:Orca|ORCA)(?![\p{Script=Latin}\p{N}_]))/gu

function collectTargetFiles() {
  const localeFiles = readdirSync(LOCALES_DIR)
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((name) => join(LOCALES_DIR, name))
  return [...localeFiles, RUNTIME_REQUIRED_PATH]
}

function replaceBrandInString(value) {
  let count = 0
  const next = value.replace(REBRAND_PATTERN, (_match, protectedSpan, brand) => {
    if (protectedSpan !== undefined) {
      return protectedSpan
    }
    count += 1
    return brand === 'ORCA' ? 'PANDORA' : 'Pandora'
  })
  return { next, count }
}

function transformJsonValues(node) {
  if (typeof node === 'string') {
    return replaceBrandInString(node)
  }
  if (Array.isArray(node)) {
    let total = 0
    const next = node.map((item) => {
      const res = transformJsonValues(item)
      total += res.count
      return res.next
    })
    return { next, count: total }
  }
  if (node !== null && typeof node === 'object') {
    let total = 0
    const next = {}
    for (const [key, value] of Object.entries(node)) {
      const res = transformJsonValues(value)
      total += res.count
      next[key] = res.next
    }
    return { next, count: total }
  }
  return { next: node, count: 0 }
}

function formatJsonLikeOriginal(data, originalRaw) {
  const eol = originalRaw.includes('\r\n') ? '\r\n' : '\n'
  const trailing = originalRaw.endsWith('\n') ? eol : ''
  let serialized = JSON.stringify(data, null, 2)
  if (eol === '\r\n') {
    serialized = serialized.replace(/\n/g, '\r\n')
  }
  return serialized + trailing
}

function collectRemainingMatches(node, pathPrefix, out) {
  if (typeof node === 'string') {
    for (const match of node.matchAll(CHECK_PATTERN)) {
      if (match[1] === undefined && match[2] !== undefined) {
        out.push({ path: pathPrefix, token: match[2], value: node })
      }
    }
    return
  }
  if (Array.isArray(node)) {
    node.forEach((item, index) => collectRemainingMatches(item, `${pathPrefix}[${index}]`, out))
    return
  }
  if (node !== null && typeof node === 'object') {
    for (const [key, value] of Object.entries(node)) {
      const nextPath = pathPrefix ? `${pathPrefix}.${key}` : key
      collectRemainingMatches(value, nextPath, out)
    }
  }
}

function runCheck(files) {
  let remainingTotal = 0
  for (const filePath of files) {
    const data = JSON.parse(readFileSync(filePath, 'utf8'))
    const hits = []
    collectRemainingMatches(data, '', hits)
    if (hits.length > 0) {
      remainingTotal += hits.length
      const rel = relative(APP_ORCA_ROOT, filePath).replace(/\\/g, '/')
      for (const hit of hits) {
        console.error(`[remaining] ${rel} ${hit.path}: ${hit.token}`)
      }
    }
  }
  console.log(`check: ${remainingTotal} remaining`)
  if (remainingTotal > 0) {
    process.exitCode = 1
  }
}

function runRebrand(files) {
  let totalReplacements = 0
  for (const filePath of files) {
    const raw = readFileSync(filePath, 'utf8')
    const data = JSON.parse(raw)
    const { next, count } = transformJsonValues(data)
    if (count > 0) {
      writeFileSync(filePath, formatJsonLikeOriginal(next, raw), 'utf8')
    }
    totalReplacements += count
    const rel = relative(APP_ORCA_ROOT, filePath).replace(/\\/g, '/')
    console.log(`${rel}: ${count}`)
  }
  console.log(`total: ${totalReplacements}`)
}

function main() {
  const checkOnly = process.argv.includes('--check')
  const files = collectTargetFiles()
  if (!checkOnly) {
    runRebrand(files)
  }
  runCheck(files)
}

main()
