# Knowledge Pandora: Fase 3 (UI di Tauri)

Pengetahuan kerja Fase 3 Pandora: cara UI upstream (React, MIT) dijalankan di webview Tauri dengan core Rust Pandora sebagai backend, keputusan keamanan, cara uji, dan jebakan yang sudah ditemui. Status dan rincian per tiket tetap di repo (`docs/plan/PROGRESS.md`, `docs/plan/tickets/3.x.md`, spek `docs/plan/fase-3-port-ui.md`).

Salinan di repo dari note vault `D:\Obsidian Vault\02 - Projects\Orca x herdr\Fase 3 - UI Orca di Tauri.md`. Perbarui keduanya saat tiket selesai.

## Posisi (16 Des 2026)

- Branch `main` satu-satunya di GitHub (16 Des: `fase/3-ui` di-merge fast-forward, `fase/*` dihapus dari remote). Kerja baru di `feat/<id>-<nama>`. Repo publik `github.com/msigitpeb-arch/pandora` (MIT) dengan GitHub Release `v1.0.0-beta.1` dan `v1.0.0-beta.2` (17 Des, terbaru).
- Selesai: Fase 3 (3.1–3.7) dan 4.1–4.4. 3.7 menutup celah setelah beta 1: Blank terminal satu pane, Settings > Agents tersimpan + model + Full access per agent, avatar GitHub, chat agy/opencode lewat ACP, opt-in chat Claude dengan dialog risiko.
- Installer 1.0.0-beta.1 dibangun ulang 16 Des dengan 3.7: `dist/windows` (NSIS) dan `dist/linux` (deb, AppImage), tidak di-commit. macOS (`.dmg`) dari artifact run `Release Bundles` untuk tag `v1.0.0-beta.1`.
- Tiket berikutnya: 4.5 review keamanan, 4.6 paket dan onboarding, 4.7 rilis v1. TODO di luar tiket ada di `docs/plan/PROGRESS.md` bagian "TODO di luar tiket".

## Arsitektur

| Bagian | Lokasi | Isi |
|---|---|---|
| UI upstream (vendor) | `app-pandora/` | Renderer React upstream, disalin utuh (MIT, atribusi di `THIRD_PARTY_NOTICES.md`). Dikecualikan dari batas ukuran file. |
| Adapter Pandora | `app-pandora/src/renderer/src/tauri/` | Membangun `window.api` untuk Tauri (`tauri-preload-api.ts`, set `globalThis.__PANDORA_TAURI__ = true`). Per namespace di `tauri/api/*-api.ts`. |
| Jembatan ke core | `tauri/core/core-client.ts` | `coreCall(method, params)` dan `onCoreEvent(nama, cb)`. |
| Core | `crates/pandora-core` | Daemon Rust: project, worktree (orchestrator), PTY, agent, fs, git. |
| Shell Tauri | `app/` | Shell Tauri (`app/src-tauri`). UI SvelteKit lama dipensiunkan di 3.6; `pnpm -C app dev` menjalankan UI di webview Tauri. |

Method yang belum punya adapter jatuh ke `web/preload-api/web-fallback-api.ts` dan menulis peringatan `[web] ... has no web implementation`. Sejak 3.5 boot check gagal bila ada peringatan ini, jadi setiap method harus punya adapter atau stub eksplisit.

### RPC core yang dipakai UI

- **Project dan worktree (3.2):** `project.*`, `orch.create/list/remove`, setting/session/keybindings tersimpan di core.
- **Terminal dan agent (3.3):** pane PTY core; `agent.start` tanpa flag bypass; status `status_changed` dipetakan ke `agentStatus` (working → working, blocked → blocked, idle → done). Hapus worktree mematikan pane dulu lalu `orch.remove`; core hanya membersihkan folder di bawah `data_dir/worktrees`.
- **File (3.4):** `fs.read_dir/read_file/write_file` (dengan `expectedMtimeMs` → Conflict), `stat`, `exists`, `create_file/dir`, `rename`, `delete`, `list_files`, `search` (git grep), `watch/unwatch` (crate `notify` 8, debounce) → event `fs_changed`.
- **Git (3.4):** `git.status` (porcelain v2), `diff`, `stage/unstage/discard/commit`, `check_ignored`, `upstream_status`, `branch_compare`, `history`, `fetch/pull/push` → event `git_changed`.
- **Agent dan settings (3.7):** `agent.list` (installed, models, `chat {protocol, models, ack_required, ack}`), `setting.get/set` untuk `agent.bypass.<id>`, `agent.args.<id>`, `agent.env.<id>`, `agent.structured_ack.claude`. `project.avatar` mengembalikan data URL avatar pemilik repo GitHub.
- **Chat (3.7):** `orch.set_chat {id, agent, model?, effort?}` mengubah worktree yang sudah ada ke mode chat (Claude ditolak tanpa ack; ditolak bila pane terminal atau sesi chat masih hidup). `session.send/history/cancel/permission/set_model`, event `session_item` (item utuh per `item_id`) dan `session_state` (idle/starting/working/blocked/exited).
- **Penjaga root:** `fs_ops/guard.rs`. Path hanya boleh di project terdaftar dan worktree orchestrator, dikanonikalisasi; ditolak bila symlink/`..` keluar root, menyentuh `.git`, atau relatif.

### Pola penting

- **Editor dibuka lokal:** di Tauri `layout.apply` untuk perintah editor ditolak, supaya renderer membuka tab sendiri (`layout-apply-send.ts`, `preview-tab-promotion.ts`).
- **Refresh Changes dari luar UI:** `git_changed` dan `fs_changed` yang menyentuh `.git/HEAD`, `.git/index`, `refs/*`, `packed-refs` (debounce 200 ms) serta perubahan file kerja di worktree (debounce 300 ms; `.git/objects` dan `.git/logs` diabaikan) diteruskan ke `onGitStatusMetadataChanged` (`git-change-signal.ts`). Commit dan file baru dari terminal/agent tampil di panel dalam ±0,3 detik.
- **Pemulihan core (4.3):** shell Tauri menyalakan ulang core setelah putus (backoff 250 ms sampai 5 s). Renderer melanjutkan pane agent lewat `agent.start` `resume:"last"` (flag resmi, mis. `claude --continue`) di tab yang sama, membuka ulang shell di cwd yang sama, atau menampilkan overlay Restart (reason `core-restart`). Renderer tidak pernah mengirim `bypass`; core memakai setelan `agent.bypass.<id>`.
- **Adapter chat (3.7, `tauri/agent-session/`):** menerjemahkan `agentSession.*` UI upstream ke `session.*` core. `getStatus` mengumumkan `agent-session.structured.v1`, `...registered-agents.v1`, dan capability stop (`agent-session.conversation-stop.v1` dkk.; tanpa itu tombol Stop tidak muncul). UI upstream memakai sessionId UUID dari envelope; alias `agent_session.alias.<sessionId>` dan `agent_session.orch_alias.<orchId>` disimpan di setting core sehingga chat bisa dibuka lagi setelah reload/restart. `close` tidak pernah memanggil `orch.remove`. Izin hanya dijawab dari klik user. Di Tauri Claude/Codex tidak otomatis punya Chat: picker memakai roster `agentSession.agents`, Claude masuk roster hanya bila `agent.structured_ack.claude` true (switch "Chat mode" + dialog risiko di Settings > Agents).
- **Izin per CLI:** agy tidak meminta izin untuk menulis file di workspace tapi meminta untuk perintah shell; Claude tidak meminta izin untuk perintah baca (`git status`) tapi meminta untuk menulis file. Pandora tidak menjawab izin otomatis dan tidak mengirim flag bypass kecuali Full access dinyalakan user.
- **Environment login shell (macOS/Linux):** app yang dibuka dari Finder/menu desktop mewarisi env minimal (tanpa `SHELL`/`TERM`, PATH tanpa Homebrew/nvm). Bila `TERM` kosong, `pandora-core` menjalankan shell user (`$SHELL`, lalu `dscl`/`getent`, cadangan `/bin/zsh` di macOS) dengan `-l -i -c "env -0"` sekali sebelum runtime tokio mulai (timeout 5 dtk), lalu menyalin hasilnya ke env proses (`login_env.rs`). PTY selalu dapat `TERM=xterm-256color` dan `COLORTERM=truecolor`. Tanpa ini terminal membuka `/bin/sh` (bash 3.2 di macOS) dan `npm`/`nvm`/agent CLI tidak ditemukan.
- **Endpoint core per `PANDORA_HOME`:** nama pipe/socket diberi hash FNV-1a dari `PANDORA_HOME` (`crates/pandora-proto/src/endpoint.rs`). Sebelumnya app dev dengan home lain menyambung ke core Pandora terpasang milik user.
- **OpenCode menahan folder worktree:** `opencode serve --service` hidup terus setelah TUI ditutup dan menjalankan server MCP ber-cwd di worktree, sehingga worktree itu tidak bisa dihapus (os error 32).
- **Deteksi shim agent (4.2):** `agent.list` menurunkan `verified` dan mengisi `unverified_reason` bila output `--version` tidak cocok `version_pattern`. Di PC uji, `gemini` adalah shim Antigravity, bukan Gemini CLI. Aturan status Gemini/Codex dari dokumentasi, OpenCode idle dari layar asli.
- **Watcher core:** `orch.remove` melepas watcher worktree; `watch` mengganti entri yang task-nya sudah mati; `unwatch` tetap bisa melepas folder yang sudah terhapus (4.1). Sebelumnya worktree yang dibuat ulang di path sama tidak pernah mengirim `fs_changed`.
- **Ketersediaan fitur:** `tauri/feature-availability.ts` membedakan dua jenis:
  - *coming-soon*: bots, plugins, browser, SSH/WSL/servers, mobile emulator, VM, integrasi (GitHub/GitLab/Linear/Jira/Bitbucket), hosted review/PR checks, computer use. Tampil dengan badge "Coming soon" dan notice "Not available in Pandora yet"; menu + menonaktifkan Browser dan Mobile Emulator dengan alasan.
  - *policy* (sengaja tidak ada): akun provider ("Signed in through official CLIs") dan akun cloud ("Pandora has no cloud account. Everything runs on this computer.").

## Keamanan (default aman, 3.5)

Aturan dasarnya di `AGENTS.md` bagian 1. Penerapannya di UI:

- `FORCED_SAFE_SETTINGS` (`tauri/api/settings-api.ts`) memaksa mati: nama branch dan judul tab lewat LLM, skema JSON remote, OAuth Gemini CLI, telemetri, resume chat setelah restart, auto-continue setelah batas usage, link preview, live update aturan status agent, berbagi riwayat/skill lintas akun, browser remote. Izin agent `ask` (default upstream `full-access`). Workspace trust dan hook status mati.
  - Sebagian item di atas ditambahkan agy di luar daftar awal dan diterima orchestrator. User bisa membukanya satu per satu.
- Akun provider: semua aksi (tambah, pilih, login ulang) menjawab "login lewat CLI resmi". Tidak ada pemilih akun, tidak ada ganti akun, tidak menyimpan kredensial.
- Usage meter, crash report, diagnostics, feedback: stub yang tidak mengirim apa pun.
- Tanpa host luar: favicon agent tidak diambil dari Google. Boot check (`config/scripts/tauri-boot/safety-audit.mjs`) hanya mengizinkan `127.0.0.1`, `localhost`, `tauri.localhost` (`ipc.localhost` adalah IPC internal Tauri).

## Cara menjalankan dan menguji

Semua dari root repo `D:\WorkStation\Personal Project\Orca x Herdr`.

| Cek | Perintah |
|---|---|
| Test UI adapter | `pnpm -C app-pandora exec vitest run --config config/vitest.config.ts src/renderer/src/tauri` |
| Typecheck | `pnpm -C app-pandora run typecheck:tauri` |
| Build | `pnpm -C app-pandora run build:tauri` |
| Boot check (fallback, host luar, setting risiko, settings, terminal, editor) | `pnpm -C app-pandora run check:tauri-boot` |
| Rust + semua | `scripts\verify.cmd` dengan `CARGO_TARGET_DIR` terpisah; jangan saat app jalan |
| Core | `cargo test -p pandora-core` |

**Uji live di app sungguhan:**
1. Jalankan app dengan `PANDORA_HOME` terisolasi, `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9333`, `CARGO_TARGET_DIR` terpisah, lalu `pnpm -C app dev` (Vite di port 5174).
2. `PANDORA_CDP_URL=http://127.0.0.1:9333 PANDORA_LIVE_REPO=<repo uji> PANDORA_LIVE_AGENT=claude pnpm -C app e2e` (menjalankan `check:tauri-live` di `app-pandora/`, langkah a–i: boot, add project, create worktree, menu klik kanan, settings, terminal, agent, files/changes, delete worktree).
3. Probe manual: Playwright `connectOverCDP('http://127.0.0.1:9333')`, panggil core dari halaman dengan `window.__TAURI_INTERNALS__.invoke('core_call', {method, params})`.
   Kalau port debug tidak pernah terbuka padahal argumen WebView2 benar, cek `netsh int ipv4 show excludedportrange protocol=tcp`: Windows (Hyper-V/WinNAT) bisa mencadangkan rentang yang memuat 9222 setelah reboot. Pakai port lain (mis. 9333) di argumen dan di skrip.
   Saat uji, pilih project uji secara eksplisit: dialog workspace baru memakai project aktif, yang bisa saja repo asli user.
4. Reset sebelum ulang: hentikan app, hapus folder `PANDORA_HOME`, `git worktree prune` dan hapus branch `live-wt-1` di repo uji.

Hasil terakhir (3.7, 16 Des): vitest tauri 152; typecheck, verify lulus; core 168 unit test + integrasi. Uji live 3.7: chat agy/opencode/Claude (kirim, streaming, reload, Allow/Deny, Stop, model), dialog opt-in Claude, Full access, avatar, Blank terminal.

## Jebakan yang sudah ditemui

- **Halaman Settings tertinggal terbuka** membuat semua langkah uji live gagal beruntun (daftar workspace tidak terlihat). Tutup dengan "Back to app" sebelum menjalankan `check:tauri-live`.
- **Langkah `i.files_and_changes`** dulu rapuh karena dua bug nyata (refresh file kerja dan watcher worktree), diperbaiki di 4.1. Run pertama setelah app dingin masih bisa timeout klik Stage.
- **Uji live gagal di satu langkah**: lihat `app-pandora/out/live-fail-<langkah>.png` dan detail diagnostik di pesan FAIL.
- **`verify.cmd` saat app jalan** gagal link (`Permission denied`) karena exe di `CARGO_TARGET_DIR` yang sama terkunci. Hentikan app dulu.
- **Branch `live-wt-1` sisa** membuat uji ulang gagal di create worktree.
- **Repo uji butuh identitas git lokal**, kalau tidak commit gagal.
- **Dialog Create worktree**: tombol submit "Create", agent default Claude; skrip memakai `Control+Enter`. Pilihan "Blank Terminal" belum bisa dipilih skrip.
- **Vite dingin** bisa >30 detik saat dialog pertama; timeout 90 detik.
- **File repo uji milik user** (mis. file untracked buatan user) jangan dihapus saat reset.
- **Kepemilikan layout di Tauri:** UI upstream Electron menyerahkan layout tab ke proses main. Di Tauri renderer yang memilikinya (`mainOwnsLayoutOf` → false, `splitPaneInMain` → false, `isTauriLocalLayoutOwner`). Fitur UI upstream yang diam di Tauri biasanya karena jalur "main owns" ini; cari `host_not_owned` / `mainOwnsLayoutOf`.
- **Folder data:** default `data_local_dir/app.pandora.desktop` sejak beta 1. Dulu `%LOCALAPPDATA%\Pandora`, yang sama dengan folder pasang NSIS. Data dev lama tidak dipindah.
- **Sidecar:** hanya lewat `pnpm -C app bundle` (`tauri.release.conf.json`). `externalBin` di `tauri.conf.json` utama memecah dev, test, dan CI. Host triple PC ini `x86_64-pc-windows-gnullvm`.
- **Build Linux Docker** jangan dijalankan bersamaan dengan build Windows (tar menyalin repo yang sedang berubah).
- **`process` tidak ada di webview Tauri.** Kode `tauri/` renderer pakai `tauri/host-platform.ts`. Vitest (Node) tidak menangkapnya, jadi uji live wajib.
- **StrictMode memasang komponen dua kali**: aksi yang memanggil core di mount (mis. `attachPane`) harus digabung bila sedang berjalan, kalau tidak muncul dua PTY.
- **Uji live menyentuh repo asli:** project user (mis. Scraping-webapp) bisa ikut terdaftar di core dev bila user memakai app dev. Skrip harus memeriksa project yang terpilih di dialog sebelum membuat workspace; worktree dan branch salah buat dihapus lewat `orch.remove` + `git branch -d`.
- **agy (e2g):** `AGY_MODELS` dipisah spasi, bukan koma. Kuota 429 berarti tunggu atau pakai model cadangan. Run yang terhenti di tengah bisa meninggalkan perubahan parsial: spec revisi berikutnya harus menyuruh melanjutkan, bukan mulai ulang. Proses `agy -p` dan `vitest` bisa tertinggal setelah run selesai; cek dan hentikan.

## Tindak lanjut terbuka

Daftar lengkap ada di `docs/plan/PROGRESS.md` bagian "TODO di luar tiket". Ringkasnya:

- Tombol "+" per project di sidebar tidak membuka dialog buat worktree.
- Override command agent tersimpan tapi belum dipakai saat launch.
- Settings > Agents "Available to install" masih menampilkan perintah instalasi CLI upstream (merek pihak ketiga).
- Belum diuji live: ganti model di tengah chat, Gemini/Codex, GUI Linux/AppImage, installer macOS.
- OpenCode menahan folder worktree (os error 32).
- Kandidat split: `pty-api.test.ts`, `worktrees-api.test.ts`, `manager.rs` (356), `turn.rs` (307). `fs-stub-api.ts` tidak dipakai. File vendor di atas 400 baris dikecualikan, dicatat saja.
- Peringatan konsol yang tersisa: `layout stream`, `agent-cli-update` (runtime tidak tersedia). Bukan error.
