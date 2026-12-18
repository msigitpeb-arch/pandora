# Fase 3: renderer UI upstream di Tauri

Keputusan user 14 Des 2026: UI/UX, settings, fitur, flow, dan animasi Pandora mengikuti UI upstream 1:1. Renderer React upstream (MIT) dibawa dan dijalankan di webview Tauri. Backend Electron diganti core Rust Pandora. Aturan: AGENTS.md bagian 1 dan 2.

## Fakta dari source UI upstream

- Renderer: sekitar 13.100 file non-test, 1,7 juta baris, plus `src/shared` sekitar 470 ribu baris. Tidak ada import `electron` di renderer.
- Semua akses ke backend lewat `window.api` (sekitar 100 namespace, sekitar 1.070 method yang dipakai renderer).
- UI upstream sudah punya build web tanpa Electron (`src/renderer/src/web`, `config/vite.web.config.ts`). Build ini membuat `window.api` dari RPC runtime, dan `withFallback()` memberi nilai default untuk method yang belum ada. Ini titik awal adapter Tauri.
- Bagian khusus Electron: tag `<webview>` (tab browser, 5 file), drag region title bar (20 file), `webUtils.getPathForFile` (13 pemakaian).

## Pendekatan

1. Source UI upstream disalin apa adanya ke `app-pandora/` (folder vendor) dengan lisensi MIT. Merek pihak ketiga diganti Pandora.
2. `window.api` versi Tauri dibuat di atas `withFallback()`: namespace yang sudah diport memanggil core Rust lewat `invoke`/event. Yang belum diport memakai nilai default, sehingga UI tetap tampil.
3. Namespace diport bertahap sesuai prioritas di bawah.
4. UI Svelte lama dipensiunkan setelah alur utama jalan di UI baru.

## Tiket

| Tiket | Isi | Selesai bila |
|---|---|---|
| 3.1 | Salin renderer + shared ke `app-pandora/`, build web di Tauri dengan `window.api` fallback, ganti merek, title bar Tauri (drag region, minimize/maximize/close) | Pandora membuka UI baru: rail, sidebar, tab, settings tampil sama dengan UI upstream, tanpa data |
| 3.2 | Port namespace inti ke core Rust: `repos`, `projects`, `projectGroups`, `worktrees`, `settings`, `keybindings`, `session`, `shell` (open URL, pilih folder), clipboard, dialog | Tambah project, Create worktree, klik kanan worktree, settings tersimpan |
| 3.3 | Terminal dan agent: `pty`, `agentStatus`, `hooks`, launch agent (menu +) | Tab agent agy/claude/codex/opencode jalan di terminal seperti UI upstream, status agent di sidebar |
| 3.4 | `git` dan `fs`: file explorer kanan, source control, diff, editor, search | Panel kanan File/Changes/Checks berfungsi |
| 3.5 | Default aman: fitur risiko (akun, usage meter, judul/branch/commit message lewat LLM, telemetri, OAuth) mati dan tidak terhubung ke backend. Bots, plugin, browser, SSH/WSL, emulator, integrasi GitHub/Linear/Jira tampil dengan status "belum tersedia" | Tidak ada panggilan provider; semua toggle risiko default off |
| 3.6 | Pensiunkan UI Svelte, perbarui e2e ke UI baru | `scripts\verify.cmd` dan e2e lolos dengan UI baru |

Tab browser, emulator, SSH/WSL, bots, plugin, dan integrasi diport belakangan sebagai fase terpisah.

## Yang perlu diputuskan user

- Batas ukuran file (AGENTS.md bagian 3): sekitar 200 file UI upstream di atas 400 baris, terbesar 4.608. Usulan: folder vendor `app-pandora/` dikecualikan dari batas ukuran, dan aturan tetap berlaku penuh untuk kode baru Pandora (adapter Tauri, core Rust).
- Cara kerja: penyalinan dilakukan dengan skrip, bukan oleh agy. agy (e2g) dipakai untuk adapter dan port Rust per namespace.
