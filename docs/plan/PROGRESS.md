# Progres Pandora v1

Satu-satunya catatan status kerja. Spek tiket ada di [PLAN.md](PLAN.md). Aturan jeda ada di [AGENTS.md bagian 5](../../AGENTS.md).

## Titik lanjut

Agent berikutnya mulai dari sini.

- **Tiket aktif:** tidak ada. 3.9 `done`, di-merge ke `main` lewat PR #8 (sidebar, auto-allow sub-agent opt-in, chat Claude/Codex default on, tour onboarding). 4.5 `done`, di-merge lewat PR #11. Peluncur build sekali klik per OS di-merge lewat PR #12. **Tiket aktif: 4.6 paket dan onboarding** (`paused`): kode updater dan onboarding sudah di-merge ke `main` lewat PR #14 (`144f2f9d`), signing terbukti di CI. Sisa: uji installer di mesin bersih dan uji update end to end dari rilis. Lalu 4.7. TODO di luar tiket ada di bagian "TODO di luar tiket" di bawah.
- **Belum di-merge:** `feat/4.7-rilis-v1` (tiket 4.7, versi `1.0.0-rc.1`), lihat "Titik jeda" di `tickets/4.7.md`.
- **Branch:** `main` (`225b459c`, PR #20; rilis terakhir tag `v1.0.0-beta.5` di `08565db0`). Tiket berikutnya dikerjakan di `feat/<id>-<nama>` dari `main` (AGENTS.md §4–5).
- **Langkah berikutnya:** lihat "Titik jeda" di `docs/plan/tickets/4.6.md` (uji installer di mesin Windows bersih + alur 4.1, lalu uji update end to end dari beta.5 ke rilis berikutnya). Rilis terbaru `v1.0.0-beta.5` (24 Des), rilis biasa supaya terbaca updater. Uji live popup chat dan auto-allow sub-agent di installer beta.4 masih terbuka. Baca `KNOWLEDGE.md` dulu.
- **Catatan build:** `target\` repo bisa kena linker error (`tauri-macros`, simbol std hilang) saat app dev jalan. Jalankan `verify.cmd` dengan `CARGO_TARGET_DIR` terpisah.

### Catatan fase sebelumnya

- **Cek visual 2.12–2.15 (14 Des, app terisolasi lewat CDP, agy chat sungguhan):** alur jalan. Temuan belum diperbaiki: (1) link `file:` di jawaban tampil sebagai markdown mentah (markdown-it menolak `file:`); (2) judul tool memakai path absolut panjang, sebaiknya relatif worktree; (3) kartu Claude punya tautan "Aktifkan chat Claude" dan toggle opt-in untuk hal yang sama; (4) halaman Agent: scrollbar di tengah, ruang kosong kanan; (5) dialog Add project tanpa scrim; (6) select di dialog Workspace baru bertipografi tebal, beda dengan input; (7) chevron blok aktivitas tidak berputar saat dibuka. Chat Claude belum dicek (opt-in tidak dinyalakan).
- **Bug kritis (14 Des): diperbaiki di `1fd72a1`.** `agy acp` tidak lagi diberi `--model`/`--effort`; model/effort diterapkan lewat `session/set_config_option` setelah `session/new`. Turn gagal ditutup dengan item error, stderr agent masuk log warn, judul tool memakai path relatif. UI chat dirapikan di `ab316b3` (link `file:`, turn gagal, medan titik hanya empty state, chevron, pill model+effort). Belum diuji dengan agy sungguhan.
- **Catatan fase 2:** Semua view 2.1–2.10 selesai, 25 test Vitest + `svelte-check` 0 error + Rust workspace test `verify: OK`. Cek visual semua halaman dilakukan di browser Vite dev (`1440x900`); alur live bersama `pandora-core` + CLI agent asli (chat stream, PTY live, handoff live, lampiran docx/sensitif, dispatch worker, skill konflik, notifikasi OS terblur, restart core live) belum diuji desktop end-to-end (masuk 3.1).
- **Catatan fase 1:** Fase 1 selesai di `fase/1-backend` (`0434da8`, 159 test). Belum di-merge ke `main`.

## Status tiket

Status: `todo`, `doing`, `paused`, `blocked`, `done`.

| Tiket | Judul | Status | Commit terakhir | Tanggal |
|---|---|---|---|---|
| 0.1 | Kerangka repo dan CI | done | lihat log | 2026-12-13 |
| 0.2 | Spike 10 pane terminal | done | fbe1cad (spike) | 2026-12-13 |
| 1.1 | Protokol IPC | done | 2601c21 | 2026-12-13 |
| 1.2 | Siklus hidup core | done | 628a47e | 2026-12-13 |
| 1.3 | PTY manager | done | b94327b | 2026-12-13 |
| 1.4 | Store dan persistensi | done | 05c5442 | 2026-12-13 |
| 1.5 | Project dan worktree | done | dbeebc0 | 2026-12-13 |
| 1.6 | Registry agent | done | fe9b798 | 2026-12-13 |
| 1.7 | Deteksi status agent | done | 9d7b652 | 2026-12-13 |
| 1.8 | Hook status Claude (opt-in) | done | 992d6be | 2026-12-13 |
| 1.9 | Transcript chat orchestrator | done | 75bb2f7 | 2026-12-13 |
| 1.10 | Mesin orkestrasi | done | 49a2722 | 2026-12-13 |
| 1.11 | Beberapa orchestrator dan handoff | done | 157a865 | 2026-12-13 |
| 1.12 | pandora-cli | done | ad943bf | 2026-12-13 |
| 1.13 | Lampiran | done | 52ab450 | 2026-12-13 |
| 1.14 | Skills | done | a48ee2c | 2026-12-13 |
| 1.15 | Event dan notifikasi | done | (commit ini) | 2026-12-13 |
| 2.1 | Shell app dan koneksi core | done | (commit ini) | 2026-12-13 |
| 2.2 | Sidebar | done | (commit ini) | 2026-12-13 |
| 2.3 | Terminal dan tab | done | (commit ini) | 2026-12-14 |
| 2.4 | Chat orchestrator | done | (commit ini) | 2026-12-14 |
| 2.5 | Composer | done | (commit ini) | 2026-12-14 |
| 2.6 | Workflow (kanban) | done | (commit ini) | 2026-12-14 |
| 2.7 | Beranda dan Notifikasi | done | (commit ini) | 2026-12-14 |
| 2.8 | Panel "Lompat ke" | done | (commit ini) | 2026-12-14 |
| 2.9 | Panel kanan | done | (commit ini) | 2026-12-14 |
| 2.10 | Skills, Agent, Pengaturan | done | (commit ini) | 2026-12-14 |
| 2.11 | Perbaikan alur UI (workspace baru, chat mode terminal) | done | 6e1b465 | 2026-12-14 |
| 2.12 | Mesin chat terstruktur di core | done | a60260b | 2026-12-14 |
| 2.13 | UI chat terstruktur | done | 18c2fb3 | 2026-12-14 |
| 2.14 | Add project dan Workspace baru | done | 6c7ba40 | 2026-12-14 |
| 2.15 | Halaman Agent: mode chat dan opt-in Claude | done | 02c186b | 2026-12-14 |
| 2.16 | Tampilan dan alur mengikuti UI upstream | done | 7ad01f8 | 2026-12-14 |
| 2.17 | Token, motion dasar, ikon lucide | done | 2f15667 | 2026-12-14 |
| 2.18 | Beranda, tambah project, banner, sidebar | done | ca64574 | 2026-12-14 |
| 2.19 | Dialog Buat workspace dan checklist | done | 960b1af | 2026-12-14 |
| 2.20 | Chat | done | b321c02 | 2026-12-14 |
| 2.21 | Picker, tab pill, menu plus | done | ba2d759 | 2026-12-14 |
| 2.22 | Pengaturan, halaman Agent, panel kanan, terminal | done | 378e150 | 2026-12-14 |
| 3.1 | UI upstream boot di Tauri, merek Pandora, title bar | done | 837bd280 | 2026-12-15 |
| 3.2 | Port namespace inti (repos, projects, worktrees, settings, dialog, clipboard) | done | 711e93f9 | 2026-12-15 |
| 3.3 | Terminal dan agent (pty, agentStatus, hooks, menu +) | done | ae678e5c | |
| 3.4 | git dan fs (panel kanan, diff, editor) | done | a8bd3b14 | |
| 3.5 | Default aman dan fitur belum tersedia | done | c8c13e83 | |
| 3.6 | Pensiunkan UI Svelte, e2e UI baru | done | 0861ec67 | 2026-12-15 |
| 3.7 | Celah UI di Tauri setelah beta 1 | done | 7458457a | blank terminal, settings agent, avatar, chat |
| 3.8 | Mode orchestrator dan workspace di folder | done | 2e714256 | tiket `tickets/3.8.md` |
| 3.9 | Sidebar, auto-allow sub-agent, tour, chat default on | done | d00f24dd | tiket `tickets/3.9.md` |
| 4.1 | Alur end to end | done | fb2f7f57 | 2026-12-15 |
| 4.2 | Agent gelombang 2 | done | a1a71e64 | Gemini/Codex dari docs, belum diuji |
| 4.3 | Resume dan pemulihan | done | e1eb878d | live 11/11 termasuk kill core |
| 4.4 | Performa | done | d23c9617 | 1 jam 10 terminal, tanpa kebocoran |
| 4.5 | Review keamanan | done | `4ba312f4` | |
| 4.6 | Paket dan onboarding | paused | `144f2f9d` | merge PR #14; sisa uji mesin bersih dan update end to end |
| 4.7 | Rilis v1 | paused | `19ef3181` | rc.1 siap di branch; tag `v1.0.0` menunggu uji |

## TODO di luar tiket

Temuan yang belum masuk tiket mana pun. Pindahkan ke tiket saat dikerjakan, hapus dari sini saat selesai.

- [ ] CSP: cabut `blob:` dari `script-src` setelah uji live editor Monaco dan terminal tanpa pelanggaran CSP. (4.5 S5)
- [ ] Client pipe Windows memeriksa pemilik server (`GetNamedPipeServerProcessId` + SID) supaya user lokal lain tidak bisa mendahului pipe. (4.5 A3)
- [ ] `SettingsSidebar.tsx` 412 baris (vendor Orca) perlu split terpisah. (3.9)
- [ ] Popup `chat-mode-intro` dan auto-allow sub-agent belum diuji live. (3.9)
- [ ] Tombol "+" per project di sidebar ("Create new worktree for <project>") tidak membuka dialog; tombol "New workspace" jalan. (3.7)
- [ ] Override command agent di Settings > Agents tersimpan tapi belum dipakai saat launch. (3.7 T2)
- [ ] Settings > Agents "Available to install" menampilkan perintah instalasi CLI upstream (merek pihak ketiga, AGENTS.md §2). (3.7)
- [ ] Uji live ganti model di tengah chat. (3.7 T4)
- [ ] Uji Gemini dan Codex dengan CLI asli (aturan status dari dokumentasi). (4.2)
- [ ] OpenCode menahan folder worktree (`opencode serve --service`, os error 32 saat hapus worktree). (4.1)
- [ ] Test `NativeChatProviderDetails.host-copy.test.tsx` gagal di `main` (tidak dijalankan CI). (3.9)
- [ ] Fitur lapor error: uji di installer Linux dan macOS (salin dan buka browser), dan cek formulir GitHub terisi otomatis. Toast dari `toast.promise` dan `toast.custom` belum punya tombol salin. (3.9)
- [ ] Error sidebar "The workspace list hit an error" masih terjadi di Linux pada beta.4 atau lebih baru; penyebab kedua belum ditemukan. Minta `logs/renderer-errors.log` atau hasil "Copy error details" dari kejadian berikutnya. (3.9)
- [ ] `loadOrchestrationSettings()` baru dipanggil saat dialog Create workspace atau Settings > Orchestration dibuka, jadi sub-agent belum tersusun di bawah orchestrator setelah app dibuka. (3.9)
- [ ] Settings > Share Skills masih menjelaskan publikasi lewat akun Orca dan memuat contoh tautan `app.orca.dev`; belum dicek apakah bisa dibuka di Pandora. (4.7)
- [ ] Teks `orca.yaml`, `.orca/...` dan perintah `orca` masih ada di pengaturan project; Pandora tidak mendukung hook itu. (4.7)
- [ ] Beberapa pesan error di shell Tauri masih berbahasa Indonesia di UI Inggris (mis. `ipc.rs`, `repos-api.ts`). (4.7)
- [ ] Folder build `target-e2e` rusak (linker crash); hapus supaya dibangun ulang. (4.7)
- [ ] `build-macos.command` belum pernah dijalankan di Mac (hanya cek sintaks); Linux dan Windows sudah diuji build sampai installer jadi. (PR #12)
- [ ] Uji GUI Linux (deb/AppImage) dan installer macOS dari artifact `Release Bundles`. (beta 1)
- [ ] Skrip `perf-soak.mjs` masih memakai port CDP 9222 tetap (tanpa env); `tauri-live-flow.mjs` sudah bisa `PANDORA_CDP_URL`.
- [ ] Kandidat split (target 300 baris): `pty-api.test.ts`, `worktrees-api.test.ts`, `crates/pandora-core/src/session/manager.rs` (356), `session/turn.rs` (307). `fs-stub-api.ts` tidak dipakai.
- [ ] Temuan cek visual 2.12–2.15 yang masih relevan di UI baru perlu dicek ulang (lihat "Catatan fase sebelumnya").

## Keputusan selama pengerjaan

Keputusan yang diambil di tengah tiket dan memengaruhi tiket lain. Format: tanggal, tiket, keputusan, alasan.

- 2026-12-14, UI: Acuan perbaikan UI adalah rekaman video UI upstream per alur dari user plus pengamatan app langsung, bukan source repo upstream (clean-room tetap). Cara kerja: [rekaman-ui-upstream.md](rekaman-ui-upstream.md), video di `.oc-reports/rekaman/`.
- 2026-12-14, 2.12: Chat terstruktur dibuat: ACP untuk agy/opencode, stream-json untuk Claude hanya opt-in lewat dialog risiko (`agent.structured_ack.claude`). Default izin tetap tanpa bypass. Menggantikan sebagian keputusan 2.11 di bawah.
- 2026-12-14, 2.14: Ditunda dari spek UI upstream: deteksi worktree yang sudah ada, setup script, tab GitHub/Smart, Advanced, Fast, ganti nama otomatis. 2.15: ditunda Command/Args/Env per agent dan daftar install.
- 2026-12-14, 2.11: Agent non-Claude memakai terminal-backed chat (terminal + composer). Structured chat lewat stream-json hanya akan dibuat sebagai opt-in berlabel risiko setelah user memutuskan.
- 2026-12-13, 0.1: `pandora-app` crate-type `rlib` saja (cdylib gagal link di gnullvm). Mobile belum target.
- 2026-12-13, 0.1: agy headless tidak bisa menjalankan perintah shell; orchestrator yang menjalankan tooling. Diperbaiki kemudian: aturan izin agy harus persis sama dengan baris perintah (lihat AGY.md "Perintah shell").
- 2026-12-14, 2.5: Tambah IPC `worktree.files` dan `worktree.diff` di `pandora-core` untuk autocomplete `@` dan panel kanan.
- 2026-12-13, 2.2: Tambah IPC `worker.list { orchestrator_id }` di `pandora-core` agar UI menampilkan daftar worker per orchestrator.
- 2026-12-13, 2.1: Font lokal via `@fontsource/geist` dan `@fontsource/geist-mono`, Vitest ditambahkan ke `verify.cmd`, client IPC Tauri memakai `CoreBridge` tunggal di atas `pandora-proto`.
- 2026-12-13, plan: dibuat. Fase 0 fondasi, fase 1 backend, fase 2 UI, fase 3 integrasi dan rilis.

## Log

- 2026-12-24, Claude Code (e2g) + agy, 4.7 dijeda: tautan Orca dibuang (1 revisi), README, CHANGELOG, lisensi MIT, versi `1.0.0-rc.1`. Commit lokal di `feat/4.7-rilis-v1`, belum di-push. Tag `v1.0.0` menunggu uji rc.1.
- 2026-12-24, Claude Code, rilis `v1.0.0-beta.5`: PR #19 di-merge (`08565db0`), Release Bundles 51579891036 sukses di 4 target, tanda tangan 4 file updater diverifikasi terhadap pubkey app, diterbitkan sebagai rilis biasa (bukan prerelease), `latest.json` publik terbaca. Belum diuji: pemasangan installer beta.5 dan update dari dalam app.
- 2026-12-24, Claude Code, PR #18 (salin dan lapor error, flake boot check) di-merge ke `main` (`7b8aa031`), 6 job CI hijau. Sumber flake terakhir: uninstaller Orca di Settings > Advanced, sekarang disembunyikan di Pandora. Belum masuk rilis, belum diuji di Linux/macOS sungguhan.
- 2026-12-24, Claude Code, lapor error (branch `feat/lapor-error`): tombol salin dan "Report issue" di layar error, toast error, error chat, layar gagal start, dan menu gear. Path dan token disensor; URL tiket disusun di Rust (`open_issue_report`, repo dikunci). Error tak tertangkap dicatat ke `logs/renderer-errors.log`. Flake boot check diperbaiki (`gh.rateLimit`, `gl.rateLimit`, `getWindowsAdministratorStatus`). PR #17 ter-merge saat job macOS-nya berstatus dibatalkan: `gh pr checks` keluar 0 walau ada yang gagal, jadi baca statusnya, bukan exit code.
- 2026-12-24, Claude Code, PR #16 (pencatatan lokal error sidebar) di-merge ke `main` (`e6f9c66d`), CI hijau di 3 OS. Belum masuk rilis; penyebab error sidebar di beta.4+ masih dicari.
- 2026-12-24, Claude Code, sidebar error (branch `fix/sidebar-error-kedua`): bug lama 3.9 direproduksi di browser (React #185, 2/2 percobaan dengan selector lama), kode sekarang tidak error di 21 percobaan acak Chromium, 9 di antaranya dengan API WebKit lama ditiru. Penyebab di beta.4+ belum ditemukan; WebKitGTK belum diuji. Ditambah: pesan error dan tombol "Copy error details" di layar error, dan catatan lokal `logs/renderer-errors.log` (maks 1 MB + 1 file lama, tidak dikirim ke mana pun).
- 2026-12-21, Claude Code (e2g, agy), 4.6: updater bertanda tangan (plugin updater/process, workflow draft Release + latest.json, UI update Orca tersambung, cek otomatis bisa dimatikan), onboarding menampilkan perintah login CLI resmi per agent, link rilis ke repo Pandora. Menunggu kunci dari user.
- 2026-12-21, Claude Code, peluncur build (PR #12): `build-windows.cmd`, `build-macos.command`, `build-linux.sh` di root (logika di `scripts/build-windows.ps1` dan `scripts/build-unix.sh`). Cek git checkout, Rust, Node 24+, pnpm 12, Xcode CLT atau paket apt; pasang yang kurang setelah konfirmasi `y`; hasil ke `dist/<os>/`. Diuji: Ubuntu 22.04 bersih di Docker (deb + AppImage), Windows lokal (NSIS). Build wajib dari git clone karena build frontend membaca `git rev-parse HEAD`.
- 2026-12-21, Claude Code, 4.6: user memasang secret signing; build uji bertanda tangan sukses di 4 target (.sig key id `7200037407A267A5`). CI boot check gagal karena `getVersion` di luar runtime Tauri, diperbaiki (`readAppVersion`). PR #14 di-merge ke `main` (`144f2f9d`). Flake boot check macOS dicatat di TODO.
- 2026-12-20, Claude Code (e2g, agy), 4.5 review keamanan: tidak ada jalur baca kredensial atau panggilan API provider. Diperbaiki: filter lampiran kredensial, auto-allow hanya allow_once, redaksi stderr di log, open_path tanpa eksekusi + peluncur app desktop terverifikasi, CSP diperketat, CI permissions read. Diterima user: A1–A6 (lihat tiket).
- 2026-12-20, Claude Code, rilis `v1.0.0-beta.4`: PR #8 (3.9) dan PR #9 (bump versi) di-merge, tag di `ac0e1c85`, Release Bundles sukses, GitHub Release prerelease dengan 5 installer.
- 2026-12-20, Claude Code + agy (e2g), 3.9 selesai (`feat/3.9-orchestrator-onboarding`, belum di-push): sidebar tidak crash saat orchestrator aktif; opt-in sub-agent tanpa izin + dialog konfirmasi; chat Claude/Codex default on + popup info; tour Settings/Agents/Orchestration + Reset tips. Verify penuh OK.
- 2026-12-20, Claude Code + agy (e2g), 3.9 dimulai (`feat/3.9-orchestrator-onboarding`): fix sidebar, auto-allow sub-agent opt-in, tour onboarding, chat Claude/Codex default on (AGENTS.md §1 diubah atas keputusan user).
- 2026-12-18, Claude Code + agy (e2g), fix 3.8 Codex (`fix/3.8-codex-picker-status`): picker Codex memakai model hasil sync + tombol refresh; status Codex 0.179 kembali idle setelah giliran; menu + menampilkan agent dan tab #orch-N mulai di folder project; gambar paste bisa dibuka dan baca gambar dibatasi ke lampiran/pilihan user; jawaban Claude tidak dobel; chat Codex opt-in lewat `codex app-server` resmi (approval on-request, sandbox workspace-write, reviewer user, tanpa akses kredensial).
- 2026-12-18, Claude Code + agy (e2g), fix 3.8 lanjutan (`feat/3.8-orchestrator-mode`): tombol stop menghentikan paksa giliran agent setelah 5 dtk bila interrupt diabaikan; tombol + dan paste gambar di composer Tauri berfungsi, lampiran dikirim ke Claude/ACP sebagai gambar atau daftar path; CLI `pandora` ada di PATH setiap sesi chat/terminal (PANDORA_CLI, tanpa ubah PATH sistem). Ikon/logo Pandora baru (dither coffer) di app, installer, favicon; README GitHub baru.
- 2026-12-17, Claude Code + agy (e2g), fix 3.8 (`feat/3.8-orchestrator-mode`): konteks ganti agent/model kini memberi label agent dan model tiap jawaban, dan agent baru diberi tahu jawaban lain bukan tulisannya (tidak lagi "jawaban sebelumnya ngawur"); ganti model di agent sama menambah catatan sekali. Resync semua agent paralel dengan timeout IPC 90 dtk dan pesan error asli. Pesan user tidak dobel setelah ganti agent (client_message_id). Tombol refresh model di picker tampil untuk semua agent dan memanggil sync core.
- 2026-12-17, Claude Code + agy (e2g), 3.8 (`feat/3.8-orchestrator-mode`): ganti agent di tengah chat kini diterapkan (targetSelection -> session.switch_agent) dengan penanda Antigravity -> OpenCode, model ACP tidak lagi diganti diam-diam. Migrasi 0009: banyak workspace per folder dan chat anak per tab. Mode orchestrator (default mati) di Settings > Orchestration, centang Orchestrator di Create workspace, sidebar orchestrator -> sub. Migrasi 0010: `task.dispatch --open-in chat` membuat chat sub-agent, laporannya dikirim ke chat orchestrator saat idle, maks 3. Tanpa flag bypass.
- 2026-12-17, Claude Code + agy (e2g), fix (`feat/3.7-project-remove-folder-flow`): sisa nama pihak ketiga dihapus dari UI Tauri (Claude Agent Teams disembunyikan karena core tidak mendukung; teks CLI, notice terminal, dan Workspace folder memakai Pandora/lokasi nyata `<data_dir>/worktrees`). Model yang menurut CLI butuh update disimpan sebagai `unavailable`, tidak bisa dipilih, dan Settings > Agents menampilkan catatan merah `claude update`. Picker model dikelompokkan per keluarga (Opus 5 / Opus 5.5). Test `general-settings-search-keywords` sudah gagal sebelum perubahan ini.
- 2026-12-17, Claude Code, fix (`feat/3.7-project-remove-folder-flow`): model Claude. Daftar hasil probe CLI tidak lagi ditimpa alias statis saat chat mulai; nama model memakai versi dari CLI ("Opus 5", "Haiku 4.5"). Probe menyimpan petunjuk update dari baris model yang dinonaktifkan CLI. Error login Claude tampil sebagai catatan merah berbahasa Inggris (login ulang di CLI resmi) ditambah petunjuk `claude update` bila CLI usang; Pandora tetap tidak menyentuh login.
- 2026-12-17, Claude Code, fix (`feat/3.7-project-remove-folder-flow`): hapus project tidak lagi ditolak saat masih ada orchestrator. Core menghentikan sesi dan terminal tiap orchestrator lalu melupakan project; worktree tetap di disk, sama seperti UI upstream. Project folder (bukan git) kini bisa membuat workspace: satu orchestrator di folder itu sendiri, tanpa branch, dan folder tidak pernah dihapus. Setelah menambah project, app membuka dialog Create workspace (pilih agent, Chat/Terminal), bukan terminal kosong. Diuji: test core, typecheck Tauri, vitest terkait, uji live di app dev dengan data terpisah.
- 2026-12-17, Claude Code, rilis: PR #2 (`feat/core-folder-models`) di-merge ke `main` (`677ba231`) setelah CI hijau di 3 OS; CI Windows sempat gagal karena core test ikut sinkron model (fix `9e1ce976`: `PANDORA_MODEL_SYNC=off` di test, timeout start 15 detik). PR #1 ditutup (isinya sudah di `main` `d92fbdbe`). Versi dinaikkan ke `1.0.0-beta.2` (`6e56c31b`), tag `v1.0.0-beta.2`, GitHub Release prerelease dengan 5 installer dari workflow `Release Bundles`. Build macOS belum dites tangan.
- 2026-12-17, Claude Code (e2g, agy), branch `feat/core-folder-models`: (1) project folder biasa/kosong bisa ditambahkan (migration 0008 `project.kind`, error `Not a valid git repository`, adapter meneruskan `kind`, satu baris workspace); (2) siklus core: app mengganti core lama kalau versi beda atau binary core lebih baru dari core yang jalan, dan mengirim `shutdown` saat app ditutup (PTY ikut mati, sesuai 4.3); build release tidak mengambil core dari PATH; (3) sinkron model dari CLI resmi (`agy models`, `opencode models`, `codex app-server` model/list, Claude `list_models` hanya kalau chat Claude dinyalakan) saat start, versi CLI berubah, tiap 15 menit, RPC `agent.refresh_models`; tanpa HTTP/kredensial/info akun; (4) Settings > Agents menampilkan app desktop per agent (terpasang, versi, Buka) dan info sinkron; CLI codex bawaan ChatGPT/Codex app dipakai kalau codex tidak di PATH. Belum dicek visual dan belum diuji di Mac. File lama yang sudah lewat 400 baris: `AgentCatalogRow.tsx` (424), perlu split terpisah.
- 2026-12-17, Claude Code, branch `feat/core-folder-models`: sinkron model juga jalan saat login CLI berubah (login, logout, ganti akun). Tiap 60 detik core hanya membandingkan mtime file login/settings tiap CLI (agy `.gemini/antigravity-cli/settings.json` + `.gemini/config/config.json`, codex `auth.json`, claude `.credentials.json`, opencode `auth.json`), sama seperti UI upstream. Isi file tidak pernah dibaca (keputusan user: boleh selama tanpa OAuth/token). Stempel dicatat sebelum probe supaya probe gagal tidak diulang tiap menit. Linux Docker belum dijalankan (Docker mati).
- 2026-12-16, Claude Code, repo: PR #1 (gilanggsb, `fix/macos-support-v2`) digabung lokal dengan `login_env.rs` di branch `feat/macos-support`. Dipakai dari PR: pane default login shell (`-l`), adapter tanpa `/bin/bash`, `env::login_shell()` (getpwuid), `scripts/*.sh`, docs build Mac. Probe PATH kedua dari PR (`env::which`/`search_path`) dibuang karena `login_env::apply()` sudah mengisi env proses (PATH, TERM) saat core mulai; `login_env` memakai `env::login_shell()`. Trailer co-author Claude dibuang dari commit PR.
- 2026-12-16, Claude Code: bug macOS/Linux dari laporan user: terminal membuka bash 3.2 tanpa `TERM` dan tanpa PATH user (`npm`/`nvm` tidak ditemukan). Core kini mengambil env login shell saat dibuka dari GUI (`login_env.rs`) dan PTY dapat `TERM`. CI: socket test pendek (sun_path macOS), boot check terminal per platform, stub `pty.management` Tauri, test hostPlatform. Diuji Linux (Docker) dan Windows; belum diuji di Mac sungguhan.
- 2026-12-16, Claude Code, repo: branch `fix/macos-support`. Pane Mac/Linux pakai login shell user (`-l`, `$SHELL` atau getpwuid), bukan `/bin/bash` hardcode di adapter Tauri; deteksi agent dan probe `--version` pakai PATH login shell; `scripts/verify.sh`/`commit.sh`; test dan boot check lulus di Mac (sun_path, ControlOrMeta, stub `macTccAttribution`). Temuan: `pandora-core` tetap hidup setelah app ditutup, jadi update app tidak mengganti core lama (perlu tiket).
- 2026-12-16, Claude Code, repo: macOS/Linux, agent dianggap belum terpasang karena app GUI cuma dapat PATH minimal. `fresh_env()` non-Windows sekarang mengambil PATH dari `$SHELL -ilc` (sekali, timeout 3 dtk, fallback env lama). Test `chat_history_ipc_returns_terminal_mode_for_non_claude_pane` sudah gagal di macOS sebelum perubahan ini.
- 2026-12-16, Claude Code, repo: CI Linux/macOS gagal di Clippy `needless_bool` (diperbaiki `8cbfdc9e`), lalu `unused variable` di `tests/events.rs` dan test handoff yang selalu gagal di Linux: mtime file dari jam kernel kasar bisa 2 ms lebih awal dari `started_at`, sehingga handoff.md dianggap basi. Diberi toleransi 100 ms (`orch/handoff.rs`). Test Rust Linux 254/254 lewat Docker. Repo dibuat satu branch `main` seperti UI upstream: LICENSE MIT, README baru, SECURITY/CONTRIBUTING, template issue/PR, About + topics, GitHub Release `v1.0.0-beta.1` dari artifact `Release Bundles`. Aturan branch di AGENTS.md diganti `feat/*` ke `main`.
- 2026-12-16, Claude Code: KNOWLEDGE.md, PROGRESS (TODO di luar tiket), docs/uji/e2e.md (port CDP), vault, dan memory diperbarui ke posisi setelah 3.7 dan push GitHub.
- 2026-12-16, Claude Code: installer Windows/Linux dibangun ulang dengan 3.7. Repo dipush ke GitHub (publik, semua branch + tag `v1.0.0-beta.1` untuk build macOS). History dipindai: tidak ada secret (hanya nilai palsu di test).
- 2026-12-16, Claude Code (e2g) + agy, 3.7 selesai: T4 chat agy/opencode (`cd037053`, `cba7206b`, 2 revisi: alias sesi, Stop, status izin), T5 opt-in chat Claude dengan dialog risiko (`7458457a`). Uji live dengan core terpisah termasuk chat Claude, verify OK. Debug port WebView2 pindah ke 9333 (9222 dicadangkan Windows).
- 2026-12-16, Claude Code (e2g, mode tidur) + agy, 3.7: T1 pane tunggal Blank (`3bc8c990`), T2 settings agent + model + Full access per agent (`6d686857`), T3 avatar GitHub lewat core (`0c8748b8`). Semua diuji live dengan core terpisah, verify OK. T4/T5 belum.
- 2026-12-15, Claude Code (e2g) + agy, 3.7 jeda: T1 sebagian (`c295eb60`, blank terminal + core terpisah per home). T1 rev2 (pane ganda) menunggu kuota agy.
- 2026-12-15, Claude Code (e2g) + agy, installer 1.0.0-beta.1: split terminal jalan (`d5d3b0f1`), tab dan split pulih setelah reload (`3122c0ce`), installer Windows NSIS + Linux deb/AppImage dibuild dan diuji, workflow macOS dibuat (`612cb07d`). Folder data pindah ke `app.pandora.desktop`.
- 2026-12-15, Claude Code (e2g) + agy, 4.4 selesai: soak 1 jam 10 terminal, memori tidak naik (heap JS datar, kemiringan negatif). Temuan: split terminal tidak jalan di Tauri. User memutuskan installer Windows + Linux (Docker) + macOS (workflow CI, push oleh user).
- 2026-12-15, Claude Code (e2g) + agy, 4.3 selesai: core dibunuh saat Claude, agy, OpenCode jalan, ketiganya dilanjutkan dengan --continue di tab yang sama; live 11/11. Temuan: service OpenCode menahan folder worktree.
- 2026-12-15, Claude Code (e2g) + agy, 4.3 sebagian: resume agent lewat agent.start + supervisor core (c69e8bac), pemulihan pane di renderer (e1eb878d). Langkah live k belum lulus; agy kena kuota 429 di rev3.
- 2026-12-15, Claude Code (e2g) + agy, 4.2 selesai: aturan status OpenCode (idle dari layar asli), Gemini/Codex dari docs (belum diuji), deteksi shim gemini di agent.list. Prompt tidak dikirim ke OpenCode karena modelnya lewat router.
- 2026-12-15, Claude Code (e2g) + agy, 4.1 selesai: uji live Claude + agy paralel, 2 bug diperbaiki (refresh Changes untuk file kerja, watcher worktree dibuat ulang); live 10/10 tiga kali berturut-turut.
- 2026-12-15, Claude Code (e2g) + agy, 3.6 selesai: UI Svelte dihapus, app/ jadi shell Tauri untuk UI baru, verify/CI/e2e pindah ke `app-pandora/`; e2e 9/9.
- 2026-12-15, Claude Code (e2g) + agy, 3.5 selesai: setting risiko dipaksa mati, stub eksplisit akun/usage/login/crash/diagnostics, tanpa request ke host luar, fitur belum diport tampil Coming soon, akun provider = kebijakan login lewat CLI resmi; Changes refresh setelah commit dari luar UI (0,3 s).
- 2026-12-15, Claude Code (e2g) + agy, 3.4 selesai: RPC fs/git di core (penjaga root, watcher notify), window.api fs/git, editor terbuka lokal. Live: explorer, status git, editor, stage+commit terbukti; skrip live 8/9 pada run terakhir (langkah file rapuh, lihat tiket).
- 2026-12-15, Claude Code (e2g) + agy, 3.3 selesai: agent dari menu + lewat core agent.start tanpa bypass, status di sidebar, Delete worktree dengan terminal aktif; check:tauri-live 8/8 (termasuk terminal dan Claude), verify OK.
- 2026-12-15, Claude Code (e2g) + agy, 3.3: terminal UI baru lewat pane core jalan live; menu + agent, agent.start aman, agentStatus, default izin dipaksa aman (wip). Dijeda: kuota agy habis (429) saat rev1 (routing agent terminal-tui ke agent.start, Delete dengan terminal aktif, worktree setengah terhapus).
- 2026-12-15, Claude Code (e2g) + agy, 3.2: core dapat orch.create tanpa agent + branch kustom, event orch, preflight.git, open_path; UI baru memanggil core untuk repos/worktrees/project groups/settings/session/keybindings; stub agar Settings dan Create workspace tidak crash. Uji live CDP di app sungguhan 6/6 PASS. Ditemukan dan diperbaiki: jendela dev 3.1 memuat entry Electron. verify OK.
- 2026-12-15, Claude Code (e2g, mode tidur) + agy, 3.1: source UI upstream (MIT, commit c942c198) diimpor utuh ke `app-pandora/`, renderer jalan di webview Tauri dengan window.api stub (default aman), merek Pandora (locale, fallback i18n, logo), tema gelap, title bar Tauri. Fase integrasi lama digeser ke Fase 4. agy sempat gagal 2x karena izin baca node_modules/pnpm store (diselesaikan lewat AGY_READ, tanpa bypass). verify OK, check:tauri-boot 3 pass bersih.
- 2026-12-14, Claude Code (e2g) + agy, 2.17–2.22: clean-room diubah (source UI upstream boleh dibaca orchestrator saja), spek-ui-source.md, token/motion/ikon lucide, beranda, tambah project, dialog workspace + checklist, chat, picker/tab/menu +, pengaturan/agent/panel kanan. Tiap tiket 1 revisi. Celah command injection di open_external_url ditemukan saat review dan ditutup. `verify: OK`, e2e 10/10.
- 2026-12-14, Claude Code (mode tidur) + agy, 2.16: UI dan alur mengikuti UI upstream dari rekaman (spek-ui.md, DESIGN.md baru), core ganti agent di chat + judul otomatis + worktree ditemukan + event project_changed, skenario e2e chat. Revisi: G2 1, G3 1, G4 2. `verify: OK`, e2e chat 9/9.
- 2026-12-14, Claude Code + agy, perbaikan 2.12/2.13: bug ACP (flag model/effort ditolak `agy acp`) dan 5 cacat UI chat dari temuan uji. 0 ronde revisi, `verify: OK`. Belum diuji dengan agent sungguhan.
- 2026-12-14, Claude Code + agy, 2.12–2.15: chat terstruktur (core ACP + Claude stream-json opt-in, UI thread/izin/composer), Add project (folder/clone/baru), Workspace baru (Ctrl+N, Chat/Terminal, model/effort), halaman Agent (mode chat, opt-in Claude, agent default), harness e2e playwright. Ronde revisi: T1 1, T2 1, T3 1, T4 2, T5 0. Semua `verify: OK`. Belum dicek visual di `tauri dev`.
- 2026-12-14, Claude Code + agy, 2.11: dialog Workspace baru + IPC `project.branches`, chat mode terminal (terminal + composer) untuk agent non-Claude, menu tab +, status bar hitung orchestrator, split `core.svelte.ts`. 0 ronde revisi, `verify: OK`. Structured chat ditahan (keputusan user).
- 2026-12-14, Antigravity, Revisi Fase 2 (2.4, 2.5, 2.6, 2.10): Chat tanpa orchestrator nonaktifkan chip/kirim + arahkan ke orchestrator baru, Workflow beri keterangan `Tambah project dulu`, Agent cek `matches=false` + nomor versi saja + tinggi kartu seragam + toggle bypass nonaktif jika tidak terdeteksi + `agent.bypass.<id>` terhubung ke `agent.start`/`orch.start` + dialog konfirmasi risiko, Skills lebar/label folder sumber + path & panduan keadaan kosong. `verify: OK`, dicek di `tauri dev`.
- 2026-12-14, Antigravity, 2.1 (perbaikan bug devCsp): Tambah `app.security.devCsp` di `app/src-tauri/tauri.conf.json` (`'unsafe-inline'` `script-src` + `ws://localhost:5173` `connect-src`), `csp` produksi tetap ketat. Verifikasi `tauri dev` & build rilis via WebView2 CDP (`Beranda` + `core jalan`, 0 error CSP di dev, font `DitherTitle` sesuai `DESIGN.md` & mockup), `verify: OK`.
- 2026-12-14, Antigravity, Fase 2 selesai (2.1–2.10 done): Shell Tauri + IPC `CoreBridge`, Sidebar + mini, Terminal xterm WebGL/DOM + Tab, Chat dither/thread/izin, Composer `@`/`/`/lampiran/handoff, Kanban Workflow, Beranda + Notifikasi (+ OS blur), Panel "Lompat ke" `Ctrl K`, Panel kanan (`Files`/`Perubahan`/`Task`), Skills/Agent/Pengaturan (`verify: OK`, 25 test Vitest + test Rust). Belum diuji live: alur interaktif lengkap bersama `pandora-core` + agent CLI sungguhan (dilanjutkan di 3.1) dan tangkapan layar HWND native Tauri (terkendala sesi desktop terisolasi; dicek visual di browser preview `1440x900`, startup Tauri + spawn `pandora-core` terverifikasi di 2.1).
- 2026-12-14, Antigravity, 2.10 selesai: `SkillsView` + `SkillCard`, `AgentsView` (PATH, Dikelola CLI, bypass amber), `SettingsView` + `SettingSegments` + `SettingSwitch` + `RestartCoreDialog`, `settingsLogic.ts` (25 test Vitest), verify OK.
- 2026-12-14, Antigravity, 2.9 selesai: `RightPanel` + `RightPanelBody` (`Files`, `Perubahan`, `Task` dengan `worktree.files`/`worktree.diff`), `rightPanelLogic.ts` (23 test Vitest), verify OK.
- 2026-12-14, Antigravity, 2.8 selesai: `JumpPalette` + `JumpPaletteRow` (`Ctrl K` & Cari sidebar, filter `Tab`, `↑↓`/`Enter`/`Esc`), `paletteLogic.ts` (21 test Vitest), verify OK.
- 2026-12-14, Antigravity, 2.7 selesai: `HomeView` (`DitherTitle`) + `HomeLists`, `NotifView` (`Semua`/`Butuh aksi`), `homeLogic.ts` + `notifyOsIfBlurred` (19 test Vitest), reset `:where(button)` di `base.css`, verify OK.
- 2026-12-14, Antigravity, 2.6 selesai: `WorkflowView`, `WorkflowColumn` (4 kolom + `Needs you`), `NewTaskDialog`, `workflowLogic.ts` (17 test Vitest), `createTask`/`dispatchTask`/`setTaskStatus`, verify OK.
- 2026-12-14, Antigravity, 2.5 selesai: `Composer` + `ComposerPopovers` (`@`/`/`, ganti agent) + `ComposerToolbar` + `AttachDialog` (`allow_sensitive`) + `HandoffCard`, `composerLogic.ts` (15 test Vitest), verify OK.
- 2026-12-14, Antigravity, 2.4 selesai: `DotField` + `DitherTitle` (`dither.ts`), `ChatEmpty`, `ChatThread` (bubble/tool/agent + salin/ulang), `ChatView` + bar izin, `chat.svelte.ts`, `WorkspaceMain`, 13 test Vitest, verify OK.
- 2026-12-14, Antigravity, 2.3 selesai: `@xterm/xterm` WebGL/DOM fallback (`renderer.ts`), `XtermPane` batch rAF + attach/detach/resize, `TabBar`, `WorkerView` strip 36px, `OrchTerminalView`, 10 test Vitest, verify OK.
- 2026-12-13, Antigravity, 2.2 selesai: IPC `worker.list`, `Sidebar`/`SidebarMini` (persistensi `layout`), `NewOrchDialog`, `AddProjectDialog`, 6 test Vitest, verify OK.
- 2026-12-13, Antigravity, 2.1 selesai: token DESIGN.md, font lokal Geist & Geist Mono, client IPC Tauri (`core_launch`, `ipc`, `commands`), layout shell (`RailNav`, `RightPanel`, `StatusBar`), store Svelte + Vitest, verify OK.
- 2026-12-13, Claude Code + agy, 1.15 selesai: topik event, subscribe dengan filter, notifikasi tersimpan, core_started. Fase 1 selesai (159 test, verify OK). Belum push/merge.
- 2026-12-13, Claude Code + agy, 1.12 selesai: CLI pandora untuk user dan agent (--json, exit code jelas, tanpa bypass), diuji terhadap core sungguhan di folder temp.
- 2026-12-13, Claude Code + agy, 1.11 selesai: beberapa orchestrator per project, ganti agent lewat .pandora/handoff.md (timeout/batal aman, chat kosong langsung), worker tidak dihentikan, arsip chat.
- 2026-12-13, Claude Code + agy, 1.10 selesai: task + status, dispatch worker di worktree, inbox worker (tidak diketik ke terminal), orchestrator dibangunkan satu prompt pendek. Diuji dengan agent palsu.
- 2026-12-13, Claude Code + agy, 1.9 selesai: transcript Claude jadi pesan chat (event chat_appended, chat.history), agent lain mode terminal. Uji live claude asli OK.
- 2026-12-13, Claude Code + agy, 1.8 selesai: hook resmi Claude opt-in (pratinjau + token), relay hanya kirim session id + event ke pipe lokal, uninstall byte-identik. Belum diuji dengan claude asli (butuh izin user memasang hook).
- 2026-12-13, Claude Code + agy, 1.14 selesai: skill dari folder sumber dipasang/dilepas per agent, hash mencegah menimpa skill yang diubah user, konflik dilaporkan.
- 2026-12-13, Claude Code + agy, 1.13 selesai: lampiran ke .pandora/lampiran (nama aman, exclude git), docx/xlsx dikonversi lokal dengan batas zip bomb, file sensitif ditolak kecuali diizinkan.
- 2026-12-13, Claude Code + agy, 1.7 selesai: layar vt100 per pane, aturan status regex + debounce, 10 fixture asli claude/agy. Uji live: trust → idle → working → blocked (izin) terdeteksi.
- 2026-12-13, Claude Code + agy, 1.6 selesai: registry lima agent (agents/*.toml), deteksi versi, agent.start dengan model/effort, bypass mati default. Gemini CLI sudah diganti Antigravity CLI (docs resmi); perlu keputusan user.
- 2026-12-13, Claude Code + agy, 1.5 selesai: project dan worktree per orchestrator (pandora/or<N>-<slug>), hapus worktree hanya bersih atau force, tanpa merge. Test IPC dipecah ke tests/ipc_*.rs.
- 2026-12-13, Claude Code + agy, 1.4 selesai: SQLite dengan migrasi bernomor, 8 tabel, layout dan pane pulih setelah restart. Clippy lintas target untuk core tidak bisa di mesin ini (SQLite bundled butuh C cross-compiler).
- 2026-12-13, Claude Code + agy, 1.3 selesai: PTY manager di core, scrollback, batch 16 ms, attach/detach per koneksi lewat IPC. 2 ronde revisi (ukuran file, warning khusus Unix).
- 2026-12-13, Claude Code + agy, 1.2 selesai: lock satu instance, ping/status/shutdown/restart, env segar dari registry, event env_changed, log berotasi. Kriteria "restart menyimpan layout" pindah ke 1.4.
- 2026-12-13, Claude Code + agy, 1.1 selesai: protokol JSON per baris + transport pipe/socket khusus user, 10 test. agy butuh izin baca vault dan registry crate.

Terbaru di atas. Satu baris per sesi kerja: tanggal, agent, tiket, apa yang selesai, di mana berhenti.

- 2026-12-13, Claude Code, izin shell agy diperbaiki: aturan agy harus sama persis dengan baris perintah dan satu penolakan menghentikan run headless. Tambah scripts/agy/settings.json dan scripts/commit.cmd.
- 2026-12-13, Claude Code + agy, 0.2 selesai: spike 10 pane, total 995 MB di menit 10 (app+webview ~500 MB), installer 2 MB. Menunggu keputusan user.
- 2026-12-13, Claude Code + agy, 0.1 selesai: kerangka workspace, app Tauri, verify.cmd, CI. 3 ronde revisi (fmt/ikon/esbuild, link cdylib).
- 2026-12-13, Claude Code + agy, 0.1: branch `fase/0-fondasi` dibuat, AGY.md ditulis, 0.1 diserahkan ke agy.

- 2026-12-13, Claude Code, plan: PLAN.md, PROGRESS.md, template tiket, dan aturan jeda ditulis. Belum ada tiket dimulai.
