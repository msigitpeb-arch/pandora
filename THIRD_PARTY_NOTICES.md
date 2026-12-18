# Third-party notices

## Orca

Sumber: https://github.com/stablyai/orca (salinan lokal `D:\WorkStation\Personal Project\Orca Official\orca`). Bagian renderer React Orca dibawa ke Pandora dan diubah. File yang berasal dari Orca dicatat di bawah lisensi ini.

```
MIT License

Copyright (c) 2026 Lovecast Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### File yang berasal dari Orca

Seluruh isi `app-pandora/` berasal dari Orca commit `c942c1987c0a37c81a7b3eb7ba2c3e637e7afc77` (lihat `app-pandora/ORCA_SOURCE_COMMIT`), disalin dengan `git archive` dari path `src`, `native`, `config`, `resources`, `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `tsconfig.json`, `components.json`, dan `LICENSE`. Ditambah `app-pandora/cloud/packages/connector-contract` dari commit yang sama (tipe yang dipakai renderer). Perubahan Pandora atas file itu tercatat di riwayat git setelah commit impor.

Format probe daftar model CLI (agy, opencode, codex, claude) di `crates/pandora-core/src/models_sync/` diporting dari Orca (`src/main/antigravity/antigravity-model-listing.ts`, `src/main/acp/acp-dialects/antigravity-model-families.ts`, `src/main/opencode/model-launch/opencode-model-catalog-listing.ts`, `src/main/codex/structured/catalog/codex-structured-model-catalog.ts`, `src/shared/agent-session/options/model-catalog/claude-model-list-probe.ts`).

Lokasi CLI Codex bawaan di dalam app desktop (macOS `.app` dan Windows MSIX) di `crates/pandora-core/src/agents/desktop.rs` diporting dari Orca (`src/shared/shell/command-resolution/codex-app-launcher.ts`, `src/shared/shell/command-resolution/windows-codex-app-dirs.ts`).
