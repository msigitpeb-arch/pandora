# Pandora

App desktop untuk menjalankan dan mengoordinasikan banyak agent coding CLI (Claude Code, Antigravity, OpenCode, Codex, Gemini) dari satu tempat. Target: Windows, macOS, Linux.

- **Core** mengikuti perilaku herdr: server background yang memegang PTY, sesi tetap hidup setelah detach atau restart, status per agent, CLI dan socket API, multi-mesin lewat SSH.
- **Fitur** mengikuti perilaku Orca: ganti project, worktree per tugas, ganti agent, model, dan effort, skill bersama untuk semua agent, orkestrasi, dan pesan antar-agent.

Ditulis ulang dari nol (clean-room). Tidak memakai kode herdr atau Orca.

## Prinsip

App hanya menjalankan CLI resmi yang sudah kamu login-kan sendiri. App tidak menyentuh token, tidak memanggil API provider, dan tidak punya fitur ganti akun. Detail di [AGENTS.md](AGENTS.md).

## Stack

- Core daemon: Rust.
- App desktop: Tauri v2 (`app/src-tauri`) dengan UI React dari Orca (`app-orca/`), terminal xterm.js.
- Agent yang didukung penuh di v1: Claude Code, Antigravity, OpenCode, Codex, Gemini CLI.

## Desain

- [DESIGN.md](DESIGN.md): aturan gaya visual.
- [design/mockup](design/mockup/README.md): mockup UI v7.2, acuan tampilan dan perilaku tiap halaman.

## Status

Fase 3 (UI Orca di Tauri): core daemon Rust + adapter Tauri untuk renderer Orca sudah berjalan. Rencana end to end per tiket ada di [docs/plan/PLAN.md](docs/plan/PLAN.md), dan posisi kerja terakhir di [docs/plan/PROGRESS.md](docs/plan/PROGRESS.md).

## Pengembangan

Prasyarat:
- Rust stable (`rustfmt`, `clippy`)
- Node.js
- pnpm
- WebView2 (Windows)

Perintah:
- Pasang dependency shell & UI: `pnpm -C app install` dan `pnpm -C app-orca install`
- Jalankan app mode development (UI Orca): `pnpm -C app dev`
- Jalankan uji e2e live (saat app berjalan dengan CDP): `pnpm -C app e2e`
- Jalankan verifikasi lengkap: `scripts\verify.cmd`
- Build binary debug: `pnpm -C app build -- --debug`
