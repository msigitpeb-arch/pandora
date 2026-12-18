import { mkdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const ROOT = resolve(import.meta.dirname, '..')
const SVG_PATH = resolve(ROOT, 'resources/brand/pandora-icon.svg')
const OUT_1024 = resolve(ROOT, 'resources/brand/pandora-icon-1024.png')
const OUT_256 = resolve(ROOT, 'docs/assets/pandora-icon.png')
const OUT_SOCIAL = resolve(ROOT, 'docs/assets/social-preview.png')

async function launchBrowser(chromium) {
  for (const channel of ['msedge', 'chrome', undefined]) {
    try {
      return await chromium.launch({ ...(channel ? { channel } : {}), headless: true })
    } catch {
      continue
    }
  }
  throw new Error('No headless browser available for playwright-core.')
}

async function renderHtml(page, { width, height, html, outPath, omitBackground = false }) {
  await page.setViewportSize({ width, height })
  await page.setContent(html, { waitUntil: 'load' })
  await page.screenshot({ path: outPath, omitBackground })
}

async function main() {
  const pwUrl = pathToFileURL(resolve(ROOT, 'app-pandora/node_modules/playwright-core/index.mjs')).href
  const { chromium } = await import(pwUrl)
  const svg = readFileSync(SVG_PATH, 'utf8')
  const svgDataUrl = `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`
  mkdirSync(resolve(ROOT, 'docs/assets'), { recursive: true })
  const browser = await launchBrowser(chromium)
  try {
    const page = await browser.newPage({ deviceScaleFactor: 1 })
    const iconHtml = (size) =>
      `<!doctype html><body style="margin:0;background:transparent;width:${size}px;height:${size}px;display:flex"><img src="${svgDataUrl}" width="${size}" height="${size}"/></body>`
    await renderHtml(page, { width: 1024, height: 1024, html: iconHtml(1024), outPath: OUT_1024, omitBackground: true })
    await renderHtml(page, { width: 256, height: 256, html: iconHtml(256), outPath: OUT_256, omitBackground: true })
    const socialHtml = `<!doctype html><body style="margin:0;width:1280px;height:640px;background:#080808;color:#F1EBDD;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;display:flex;align-items:center;padding:0 112px;gap:64px;box-sizing:border-box"><img src="${svgDataUrl}" width="240" height="240" style="flex:0 0 auto"/><div style="display:flex;flex-direction:column;gap:18px"><div style="font-size:84px;font-weight:700;letter-spacing:-0.03em;line-height:1">Pandora</div><div style="font-size:30px;opacity:0.85;line-height:1.3">Run your own AI coding agents side by side</div></div></body>`
    await renderHtml(page, { width: 1280, height: 640, html: socialHtml, outPath: OUT_SOCIAL })
  } finally {
    await browser.close()
  }
}

await main()
