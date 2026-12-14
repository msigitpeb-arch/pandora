import { resolve } from 'node:path'
import { defineConfig, type Alias } from 'vite'
import webConfig from './vite.web.config.ts'

const rawWebAlias = webConfig.resolve?.alias
const webAliases: Alias[] = Array.isArray(rawWebAlias)
  ? rawWebAlias
  : Object.entries(rawWebAlias ?? {}).map(([find, replacement]) => ({
      find,
      replacement: String(replacement)
    }))

export default defineConfig({
  ...webConfig,
  cacheDir: resolve('.cache/vite/tauri'),
  resolve: {
    ...webConfig.resolve,
    alias: [
      {
        find: /^.*resources\/logo\.svg$/,
        replacement: resolve('src/renderer/src/tauri/brand/pandora-logo.svg')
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
