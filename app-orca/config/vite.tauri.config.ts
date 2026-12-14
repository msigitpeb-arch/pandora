import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import webConfig from './vite.web.config.ts'

export default defineConfig({
  ...webConfig,
  cacheDir: resolve('.cache/vite/tauri'),
  resolve: {
    ...webConfig.resolve,
    alias: {
      ...webConfig.resolve?.alias,
      'node:crypto': resolve('src/renderer/src/tauri/shims/node-crypto.ts'),
      crypto: resolve('src/renderer/src/tauri/shims/node-crypto.ts')
    }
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
