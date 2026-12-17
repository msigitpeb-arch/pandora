import { existsSync, renameSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig, type Alias, type Plugin } from 'vite'
import webConfig from './vite.web.config.ts'

function renameTauriEntryHtml(): Plugin {
  return {
    name: 'rename-tauri-entry-html',
    closeBundle() {
      const src = resolve('out/tauri/tauri-index.html')
      const dest = resolve('out/tauri/index.html')
      if (existsSync(src)) {
        renameSync(src, dest)
      }
    }
  }
}

const rawWebAlias = webConfig.resolve?.alias
const webAliases: Alias[] = Array.isArray(rawWebAlias)
  ? rawWebAlias
  : Object.entries(rawWebAlias ?? {}).map(([find, replacement]) => ({
      find,
      replacement: String(replacement)
    }))

export default defineConfig({
  ...webConfig,
  plugins: [...(webConfig.plugins ?? []), renameTauriEntryHtml()],
  cacheDir: resolve('.cache/vite/tauri'),
  resolve: {
    ...webConfig.resolve,
    alias: [
      {
        find: /^.*resources\/logo\.svg$/,
        replacement: resolve('src/renderer/src/tauri/brand/pandora-logo.svg')
      },
      {
        find: /^.*resources\/icon\.png(?=\?|$)/,
        replacement: resolve('../resources/brand/pandora-icon-1024.png')
      },
      ...webAliases,
      { find: 'node:crypto', replacement: resolve('src/renderer/src/tauri/shims/node-crypto.ts') },
      { find: 'crypto', replacement: resolve('src/renderer/src/tauri/shims/node-crypto.ts') }
    ]
  },
  server: {
    host: '127.0.0.1',
    port: 5174,
    strictPort: true
  },
  build: {
    ...webConfig.build,
    outDir: resolve('out/tauri'),
    rollupOptions: {
      ...webConfig.build?.rollupOptions,
      input: resolve('src/renderer/tauri-index.html')
    }
  }
})
