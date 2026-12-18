# Rencana implementasi Pandora v1

Plan ini end to end, dari repo kosong sampai app bisa dipasang dan dipakai. Isinya spek per tiket. Status kerja **tidak** ditulis di sini, tapi di [PROGRESS.md](PROGRESS.md).

Acuan wajib:
- [AGENTS.md](../../AGENTS.md): keamanan akun provider, clean-room, standar kode, git.
- [DESIGN.md](../../DESIGN.md) dan [design/mockup](../../design/mockup/README.md) (v7.2): tampilan dan perilaku UI. Semua tiket UI harus sama dengan mockup.
- Vault: `D:\Obsidian Vault\02 - Projects\Orca x herdr\Orca x herdr.md` untuk alasan di balik keputusan.

## Cara memakai plan ini

1. Kerjakan tiket berurutan sesuai nomor, kecuali kolom "Butuh" bilang lain.
2. Sebelum mulai, baca bagian "Titik lanjut" di PROGRESS.md. Di sana tertulis tiket aktif dan langkah berikutnya.
3. Mulai tiket = salin [TICKET_TEMPLATE.md](TICKET_TEMPLATE.md) ke `tickets/<id>.md`, lalu isi.
4. Plan boleh dijeda di mana saja, termasuk di tengah tiket. Aturan jeda ada di [AGENTS.md bagian 5](../../AGENTS.md).
5. Fase 1–3 bisa dijalankan agy satu fase penuh tanpa interupsi. Aturannya di [AGY.md](AGY.md).
6. Kalau spek tiket ternyata salah atau kurang, jangan diam-diam menyimpang. Tulis di "Catatan" tiket, ubah PLAN.md dalam commit terpisah, dan sebut di log PROGRESS.md.

## Arsitektur singkat

```
pandora-app (Tauri v2 + UI upstream)     ──┐
pandora-cli (dipakai user dan agent)    ──┼── IPC: named pipe (Windows) / Unix socket
                                          │
pandora-core (daemon Rust) ───────────────┘
  ├─ PTY manager (portable-pty) ── CLI resmi: claude, agy, opencode, codex, gemini
  ├─ store (SQLite) ── project, orchestrator, task, layout
  ├─ worktree, agent registry, status detector, orkestrasi, lampiran, skills
  └─ event bus ── notifikasi, status, output terminal (batch ~16 ms)
```

Struktur repo yang dituju:

```
crates/pandora-proto   tipe pesan IPC, dipakai semua program
crates/pandora-core    daemon
crates/pandora-cli     CLI
app/                   Shell Tauri v2 (src-tauri)
app-pandora/                    UI React upstream + adapter Tauri
agents/                aturan per agent (TOML) + rekaman layar untuk test
docs/plan              plan, progress, tiket
design/mockup          acuan UI
```

## Aturan yang berlaku untuk semua tiket

- Kode minimal. Target 300 baris per file dan 30 per fungsi, batas keras 400 dan 50. Entry file (`main.rs`, `lib.rs` Tauri, `+layout.svelte`) hanya wiring. Tanpa komentar slop.
- Tidak menyentuh token, cookie, API key, atau file kredensial agent. Tidak memanggil API provider. Tidak ada OAuth, tidak ada layar login, tidak ada ganti akun.
- Flag bypass agent mati secara default. Telemetri tidak ada.
- Setiap tiket selesai dengan test atau cek yang bisa dijalankan ulang. Repo harus tetap build di setiap commit.
- UI: warna, font, dan ukuran hanya dari token DESIGN.md. Font Geist dibundel lokal (app jalan offline, tanpa Google Fonts).

---

## Fase 0: Fondasi

### 0.1 Kerangka repo dan CI
- **Tujuan:** workspace Cargo + app Tauri v2/SvelteKit kosong yang build di Windows, macOS, Linux.
- **Langkah:**
  - [ ] Workspace Cargo dengan crate `pandora-proto`, `pandora-core`, `pandora-cli` (masing-masing hello world).
  - [ ] `app/` dari template Tauri v2 + SvelteKit (`adapter-static`, SSR mati, fallback `index.html`), pnpm.
  - [ ] Lint dan format: `cargo fmt`, `cargo clippy -D warnings`, `svelte-check`, `prettier`.
  - [ ] `scripts/verify.cmd` (tanpa argumen) menjalankan verifikasi standar AGY.md dan keluar dengan kode gagal kalau ada yang merah.
  - [ ] GitHub Action build + test di tiga OS (belum dijalankan sebelum remote dihubungkan user).
- **Selesai kalau:** `scripts\verify.cmd` hijau dan `pnpm -C app tauri build --debug` lulus lokal.
- **Butuh:** -

### 0.2 Spike 10 pane terminal (go/no-go stack)
- **Tujuan:** buktikan Tauri + xterm.js kuat untuk 10 terminal sekaligus sebelum fase 1.
- **Langkah:**
  - [ ] Di branch spike: Tauri memanggil `portable-pty` langsung, 10 pane xterm.js (WebGL di Windows/macOS, DOM di Linux).
  - [ ] Output dikirim per batch ~16 ms.
  - [ ] Ukur working set RAM setelah 10 menit output terus-menerus, ukuran installer, dan jank saat scroll.
  - [ ] Tulis hasil ke `docs/spike/0.2-terminal.md`.
- **Selesai kalau:** laporan ada, dan user memutuskan lanjut Tauri atau tidak. Kode spike tidak di-merge ke main.
- **Butuh:** 0.1

---

## Fase 1: Backend (core daemon + CLI)

### 1.1 Protokol IPC
- **Tujuan:** satu bahasa pesan untuk app, CLI, dan core.
- **Langkah:**
  - [ ] `pandora-proto`: request/response/event dalam JSON per baris, field `v` untuk versi protokol.
  - [ ] Transport: named pipe di Windows, Unix socket di macOS/Linux (crate `interprocess`). Hanya user yang sama yang bisa konek.
  - [ ] Error bertipe, tanpa panic di jalur pesan.
- **Selesai kalau:** test round trip request/response/event lulus di tiga OS. Pesan dengan versi tidak dikenal ditolak dengan error jelas.
- **Butuh:** 0.1

### 1.2 Siklus hidup core
- **Tujuan:** daemon yang jelas kapan hidup, dengan env segar.
- **Langkah:**
  - [ ] Satu instance per user (lock file). Perintah `ping`, `status` (sejak kapan jalan, versi), `shutdown`, `restart`.
  - [ ] Env untuk agent dibaca ulang dari sistem saat spawn (Windows: env user + mesin dari registry), bukan warisan proses core.
  - [ ] Deteksi env sistem berubah sejak core start, kirim event `env_changed`.
  - [ ] Log ke file lokal dengan rotasi. Log tidak pernah memuat isi env.
- **Selesai kalau:** test: start dua kali ditolak; restart menyimpan layout; agent baru setelah env diubah melihat nilai baru.
- **Butuh:** 1.1

### 1.3 PTY manager
- **Tujuan:** core memegang semua terminal.
- **Langkah:**
  - [ ] Spawn, write, resize, kill lewat `portable-pty`. Tiap pane punya id, cwd, perintah, status proses.
  - [ ] Ring buffer scrollback per pane (batas bisa diatur).
  - [ ] Stream output ke client per batch (~16 ms atau saat buffer penuh). Client yang baru attach dapat isi buffer dulu.
  - [ ] Detach/attach client tanpa mematikan proses.
- **Selesai kalau:** test spawn `echo`, input/output, resize, kill, attach ulang mendapat scrollback. Uji manual 10 pane jalan bersamaan.
- **Butuh:** 1.2

### 1.4 Store dan persistensi
- **Tujuan:** state bertahan setelah restart.
- **Langkah:**
  - [ ] SQLite (`rusqlite`) dengan migrasi bernomor. Tabel: project, orchestrator, worker, task, message, layout, setting.
  - [ ] Data hanya lokal di folder data app. Tidak ada token di skema mana pun.
  - [ ] Pulihkan layout dan daftar pane setelah restart (proses lama sudah mati, tandai `exited`).
- **Selesai kalau:** test migrasi dari kosong, simpan dan baca tiap entitas, restart memulihkan layout.
- **Butuh:** 1.3

### 1.5 Project dan worktree
- **Tujuan:** model project → orchestrator → worktree.
- **Langkah:**
  - [ ] Tambah/hapus project (folder repo git). Baca branch aktif, status bersih/kotor.
  - [ ] Buat worktree + branch per orchestrator: `pandora/or<N>-<slug>` dari base yang dipilih (default branch utama).
  - [ ] Worker bekerja di worktree orchestrator-nya.
  - [ ] Hapus worktree hanya kalau bersih, atau dengan konfirmasi eksplisit. Tidak pernah merge otomatis.
- **Selesai kalau:** test di repo sementara: buat dua orchestrator, keduanya punya worktree terpisah, perubahan di satu tidak terlihat di yang lain.
- **Butuh:** 1.4

### 1.6 Registry agent
- **Tujuan:** lima CLI dikenal tanpa hardcode.
- **Langkah:**
  - [ ] File `agents/<id>.toml`: binary, argumen default, flag model/effort, flag bypass (mati default), cara resume, folder skill, aturan status.
  - [ ] Deteksi binary di PATH dan versinya (`--version`). Tidak membaca file login atau config kredensial.
  - [ ] Launch agent di pane dengan pilihan model/effort lewat flag resmi.
- **Selesai kalau:** test parse kelima file. `pandora agent list` menampilkan terdeteksi/tidak. Launch `claude` dan `agy` di pane jalan.
- **Butuh:** 1.3

### 1.7 Deteksi status agent
- **Tujuan:** tahu kapan agent working, blocked (minta izin/tanya), idle, done.
- **Langkah:**
  - [ ] Pembaca layar per pane (baris terakhir yang terlihat) + aturan regex dari `agents/<id>.toml`.
  - [ ] Event `status_changed` dengan debounce.
  - [ ] Rekaman layar contoh di `agents/fixtures/<id>/` dan test per aturan. Urutan: Claude Code dan agy dulu.
- **Selesai kalau:** test fixture lulus untuk claude dan agy. Uji manual: prompt izin claude terdeteksi `blocked`.
- **Butuh:** 1.6

### 1.8 Hook status Claude (opt-in)
- **Tujuan:** status Claude lebih akurat lewat hook resminya.
- **Langkah:**
  - [ ] Pasang/lepas hook di config Claude milik user, hanya setelah user setuju, dengan pratinjau perubahan.
  - [ ] Hook hanya mengirim session id + status ke pipe lokal. Tidak membaca kredensial.
  - [ ] Uninstall mengembalikan file persis seperti semula.
- **Selesai kalau:** test pasang → lepas menghasilkan file identik. Tanpa hook, 1.7 tetap jalan.
- **Butuh:** 1.7

### 1.9 Transcript chat orchestrator
- **Tujuan:** sumber data untuk tampilan chat di atas terminal.
- **Langkah:**
  - [ ] Claude Code: baca file transcript sesi milik user di disk (bukan file kredensial) dan ubah jadi pesan: user, agent, tool, izin.
  - [ ] Agent lain: tampilan chat dibuat dari layar terminal kalau aturannya cukup, kalau tidak UI jatuh ke tampilan terminal. Putuskan per agent di tiket ini dan catat.
  - [ ] Event `chat_appended` ke client.
- **Selesai kalau:** test dengan transcript contoh menghasilkan urutan pesan yang benar. Keputusan per agent tertulis di tiket.
- **Butuh:** 1.7

### 1.10 Mesin orkestrasi
- **Tujuan:** orchestrator memecah tugas ke worker, worker melapor balik.
- **Langkah:**
  - [ ] Task: spek, agent, status Ready → On going → Review → Done (+ Needs you, Gagal), milik satu orchestrator.
  - [ ] Dispatch: menjalankan task = spawn worker di worktree orchestrator dengan prompt dari spek.
  - [ ] Pesan worker → orchestrator: `status`, `worker_done`, `question`, `escalation` disimpan di inbox, tidak diketik paksa ke input.
  - [ ] Orchestrator dibangunkan dengan satu prompt pendek ke terminalnya saat ada pesan, lalu membaca inbox lewat CLI.
  - [ ] Pane worker mendapat env yang menjelaskan cara memanggil `pandora` (lihat 1.12).
- **Selesai kalau:** test integrasi dengan agent palsu (script shell yang meniru CLI): task dibuat, dispatch, `worker_done`, status jadi Review, setujui → Done.
- **Butuh:** 1.5, 1.7

### 1.11 Beberapa orchestrator dan handoff
- **Tujuan:** O1, O2, … per project, dan ganti agent orchestrator.
- **Langkah:**
  - [ ] Buat orchestrator: pilih agent, worktree baru (1.5), pane baru.
  - [ ] Ganti agent: minta agent lama menulis `.pandora/handoff.md` (tujuan, task, status) lewat prompt biasa, tunggu file ada dan stabil, hentikan pane lama, mulai agent baru dengan prompt membaca file itu. Chat lama disimpan sebagai riwayat. Worker tidak dihentikan.
  - [ ] Chat kosong: ganti langsung tanpa handoff.
  - [ ] Timeout dan batal: kalau handoff tidak muncul, agent lama tetap jalan dan user diberi tahu.
- **Selesai kalau:** test dengan agent palsu: handoff sukses, timeout, dan chat kosong.
- **Butuh:** 1.10

### 1.12 pandora-cli
- **Tujuan:** satu CLI untuk user dan agent.
- **Langkah:**
  - [ ] User: `status`, `restart`, `project add|list`, `orch new|list|switch-agent`, `agent list|start`, `pane list|read|send`.
  - [ ] Agent (dipanggil dari pane): `task create|list`, `worker done|ask`, `inbox check`, `handoff done`.
  - [ ] Output manusia default, `--json` untuk mesin.
- **Selesai kalau:** test tiap subcommand terhadap core sungguhan di folder sementara.
- **Butuh:** 1.10

### 1.13 Lampiran
- **Tujuan:** file yang dilampirkan bisa dibaca semua agent.
- **Langkah:**
  - [ ] Salin ke `.pandora/lampiran/` di worktree, nama aman dan unik.
  - [ ] Konversi lokal: docx → md, xlsx → csv (crate Rust, tanpa layanan luar).
  - [ ] Peringatan untuk file sensitif (`.env`, `credentials*`, kunci privat).
  - [ ] `.pandora/` masuk `.git/info/exclude` worktree.
- **Selesai kalau:** test salin, konversi contoh docx dan xlsx, deteksi file sensitif.
- **Butuh:** 1.5

### 1.14 Skills
- **Tujuan:** satu skill dipasang ke folder skill tiap agent.
- **Langkah:**
  - [ ] Daftar skill dari folder sumber milik user. Pasang/lepas per agent memakai folder skill dari registry (1.6).
  - [ ] Tidak menimpa skill yang sudah diubah user (cek hash), tampilkan konflik.
- **Selesai kalau:** test pasang ke dua agent, lepas, dan konflik terdeteksi.
- **Butuh:** 1.6

### 1.15 Event dan notifikasi
- **Tujuan:** semua perubahan penting jadi event yang bisa di-subscribe.
- **Langkah:**
  - [ ] Event bus: status agent, task berubah, pertanyaan worker, env berubah, core restart.
  - [ ] Notifikasi tersimpan (baca/belum), aksi terkait (Balas, Review).
  - [ ] `subscribe` di IPC dengan filter.
- **Selesai kalau:** test subscribe menerima event dari 1.7, 1.10, 1.2.
- **Butuh:** 1.10

---

## Fase 2: UI (Tauri + SvelteKit, sesuai mockup v7.2)

Setiap tiket UI: bandingkan dengan artboard mockup yang sama, screenshot sebelum selesai, cek keyboard dan kontras (DESIGN.md bagian 7).

### 2.1 Shell app dan koneksi core
- **Tujuan:** jendela app yang tersambung ke core.
- **Langkah:**
  - [ ] Token DESIGN.md jadi CSS variable. Geist dan Geist Mono dibundel lokal.
  - [ ] Backend Tauri jadi client IPC core: start core kalau belum jalan, teruskan event ke UI. Capabilities dan CSP ketat, tanpa URL remote.
  - [ ] Layout: rail 48px, area tengah, panel kanan 300px, status bar 26px (status core, sejak kapan, ringkasan worker, folder lampiran).
  - [ ] Store Svelte untuk state dari core.
- **Selesai kalau:** app terbuka, status bar menampilkan data core asli, rail berpindah halaman kosong.
- **Butuh:** 1.15

### 2.2 Sidebar
- **Tujuan:** sidebar sama dengan mockup.
- **Langkah:**
  - [ ] Project, branch `main`, tombol "+ Orchestrator baru" di atas daftar.
  - [ ] Grup per orchestrator dengan chevron buka/tutup, worker menjorok, badge Needs you/Review.
  - [ ] Mode kecil 56px. Tombol Cari (`Ctrl K`).
  - [ ] Dialog "Orchestrator baru": pilih agent, worktree yang akan dibuat.
- **Selesai kalau:** data asli dari core, buka/tutup tersimpan, dialog membuat orchestrator sungguhan.
- **Butuh:** 2.1, 1.11

### 2.3 Terminal dan tab
- **Tujuan:** terminal polos untuk worker dan tampilan terminal orchestrator.
- **Langkah:**
  - [ ] Komponen xterm.js: WebGL di Windows/macOS, DOM di Linux, fallback otomatis saat konteks WebGL hilang.
  - [ ] Output batch dari core, input dan resize ke core.
  - [ ] Bar tab (orchestrator dan worker), `+` membuka dialog orchestrator baru.
  - [ ] Halaman worker: strip 36px (nama, agent, status, Needs you), terminal penuh, tanpa composer.
- **Selesai kalau:** jalankan agent sungguhan di worker, ketik dan resize normal, 10 tab tidak bocor memori dalam uji 10 menit.
- **Butuh:** 2.1, 1.3

### 2.4 Chat orchestrator
- **Tujuan:** chat di atas terminal dengan gaya dithering.
- **Langkah:**
  - [ ] Medan titik dan judul dithering (DESIGN.md 6a), hanya di chat orchestrator.
  - [ ] Keadaan kosong dengan saran, thread chat dari 1.9, kartu tool, bar izin (Izinkan/Tolak mengirim tombol ke terminal).
  - [ ] Tombol "Lihat terminal" / "Tampilan chat".
- **Selesai kalau:** chat Claude sungguhan tampil sinkron dengan terminalnya, izin bisa dijawab dari bar.
- **Butuh:** 2.3, 1.9

### 2.5 Composer
- **Tujuan:** kotak input orchestrator.
- **Langkah:**
  - [ ] Kirim teks ke terminal agent. `@` file dari worktree, `/` perintah agent.
  - [ ] Lampiran (1.13) dengan chip dan peringatan file sensitif.
  - [ ] Tombol agent dengan menu ganti agent + kartu konfirmasi handoff (1.11).
  - [ ] Pilihan model hanya lewat perintah resmi CLI (mis. `/model`), baris meta `O1 · claude · worktree`.
- **Selesai kalau:** semua alur di atas jalan dengan agent sungguhan.
- **Butuh:** 2.4, 1.11, 1.13

### 2.6 Workflow (kanban)
- **Tujuan:** board per project.
- **Langkah:**
  - [ ] Empat kolom, kartu dengan label orchestrator, baris output terakhir, Needs you.
  - [ ] Filter Semua / O1 / O2. Aksi Mulai, Setujui, Revisi, Buka. Task baru.
- **Selesai kalau:** aksi mengubah task di core dan tampil di semua view.
- **Butuh:** 2.1, 1.10

### 2.7 Beranda dan Notifikasi
- **Langkah:**
  - [ ] Beranda: judul dithering, workspace aktif (orchestrator dan project saja, dengan jumlah terminal), Perlu perhatian.
  - [ ] Notifikasi: Semua / Butuh aksi, aksi Balas/Review. Notifikasi OS saat app tidak fokus.
- **Selesai kalau:** data asli, aksi membuka tab yang benar.
- **Butuh:** 2.2, 1.15

### 2.8 Panel "Lompat ke" (Ctrl K)
- **Langkah:**
  - [ ] Sesuai DESIGN.md 6c: chat dan terminal terakhir, workspace terakhir, filter, ↑↓ Enter Esc Tab, keadaan kosong.
- **Selesai kalau:** dari mana pun Ctrl K membuka panel, Enter membuka tab yang benar.
- **Butuh:** 2.3

### 2.9 Panel kanan
- **Langkah:**
  - [ ] Files (pohon worktree aktif), Perubahan (diff git dengan +/−), Task (task orchestrator aktif).
- **Selesai kalau:** data asli dari worktree aktif, berganti saat pindah orchestrator.
- **Butuh:** 2.2

### 2.10 Skills, Agent, Pengaturan
- **Langkah:**
  - [ ] Skills: daftar, chip per agent, Pasang ke semua (1.14).
  - [ ] Agent: terdeteksi di PATH, "Login: Dikelola CLI", toggle bypass mati default dengan peringatan amber, tombol buka terminal.
  - [ ] Pengaturan: renderer, batch output, workaround NVIDIA/Wayland (Linux), lampiran, restart core dengan dialog konfirmasi, saat keluar, telemetri mati.
- **Selesai kalau:** semua toggle tersimpan di core dan berpengaruh.
- **Butuh:** 2.1, 1.14

Tiket 2.12–2.15 ditambahkan 2026-12-14 setelah pengamatan alur UI upstream ([spek-alur-chat.md](spek-alur-chat.md)).

### 2.12 Mesin chat terstruktur di core
- **Langkah:**
  - [ ] Sesi chat per orchestrator (`open_in: chat`): proses agent dijalankan saat pesan pertama, event jadi item chat tersimpan (migrasi 0006), IPC `session.*`.
  - [ ] Adapter ACP (`agy acp`, `opencode acp`).
  - [ ] Adapter Claude stream-json, hanya opt-in (`agent.structured_ack.claude`), tanpa bypass default, `--session-id` lalu `--resume`.
- **Selesai kalau:** izin dijawab dari UI, cancel dan ganti model bekerja, test dengan agent palsu lulus.
- **Butuh:** 1.6, 1.10

### 2.13 UI chat terstruktur
- **Langkah:**
  - [ ] Thread per turn: bubble user, blok aktivitas (tool, pemikiran, plan), jawaban markdown aman, kartu izin.
  - [ ] Composer chat: kirim/Stop, pill model dan effort.
- **Selesai kalau:** orchestrator chat tampil tanpa xterm, mode terminal tidak berubah.
- **Butuh:** 2.12

### 2.14 Add project dan Workspace baru
- **Langkah:**
  - [ ] Add project: pilih folder (dialog OS), clone dari URL, project baru.
  - [ ] Workspace baru: Ctrl+N, nama acak, Chat/Terminal, model dan effort.
- **Selesai kalau:** ketiga cara tambah project dan kedua mode workspace bisa dibuat dari UI.
- **Butuh:** 2.12

### 2.15 Halaman Agent: mode chat dan opt-in Claude
- **Langkah:**
  - [ ] Pilihan Chat/Terminal per agent, opt-in chat Claude lewat dialog risiko, agent default.
- **Selesai kalau:** ack hanya menyala lewat dialog, mematikannya mengembalikan mode ke terminal.
- **Butuh:** 2.14

---

## Fase 3: UI upstream di Tauri

Ditambahkan 15 Des 2026 atas keputusan user (UI/UX, settings, fitur, flow, dan animasi mengikuti UI upstream 1:1). Detail dan tiket 3.1–3.6: [fase-3-port-ui.md](fase-3-port-ui.md). Fase integrasi dan rilis lama bergeser menjadi Fase 4 (nomor tiket 3.x lama menjadi 4.x).

### 3.8 Mode orchestrator dan workspace di folder

- **Tujuan:** setiap workspace punya satu chat orchestrator dan chat sub-agent di bawahnya; orchestrator bisa men-spawn sub-agent sendiri saat mode orchestrator menyala. Keputusan user 17 Des 2026.
- **Langkah:**
  - [ ] T1 Ganti agent di tengah chat: pilihan agent di picker diteruskan ke `session.switch_agent`, penanda "Antigravity → OpenCode", model ACP yang ditolak tidak diganti diam-diam.
  - [ ] T2 Migrasi `0009`: `orchestrator.parent_id`, `orchestrator.is_orchestrator`. Project folder bisa punya banyak workspace di folder yang sama; id worktree renderer unik per orchestrator; tab chat berikutnya di workspace = orchestrator anak.
  - [ ] T3 Settings > Orchestration: saklar "Orchestrator mode" (default mati). Centang "Orchestrator" di Advanced dialog Create workspace. Sidebar: workspace → orchestrator → dropdown sub-agent. Tab urut orchestrator lalu sub.
  - [ ] T4 `task.dispatch` dengan `open_in=chat` membuat chat anak; laporan sub-agent dikirim ke chat orchestrator saat idle; instruksi `pandora task` di pesan pertama orchestrator; maks 3 sub-agent bersamaan.
- **Keamanan akun (§1):** izin sub-agent mengikuti Settings > Agents, tanpa flag bypass; mode default mati; orchestrator hanya dibangunkan oleh laporan sub-agent.
- **Selesai kalau:** test core + vitest lulus, uji live di app dev dengan data terpisah.

## Fase 4: Integrasi, rilis, dan agent lain


### 2.16 Tampilan dan alur mengikuti UI upstream

Ditambahkan 2026-12-14 atas keputusan user. Spek: [spek-ui.md](spek-ui.md). Beranda, tambah project + worktree ditemukan, buat workspace, chat sampai jawaban, blok tool, ganti model dan agent di tengah chat, judul otomatis, animasi. Tanpa nama/logo UI upstream, pemilih akun, host remote.

### 4.1 Alur end to end
- **Langkah:**
  - [ ] Skenario (disesuaikan ke UI upstream sejak Fase 3, 15 Des 2026): tambah project → worktree A dengan Claude dan worktree B dengan Antigravity jalan paralel → status kedua agent di sidebar → terminal → file dan Changes → commit dari terminal/agent ter-refresh → pindah worktree → hapus worktree. Skenario lama (O1 memecah task, kanban, Needs you, handoff) milik UI Svelte yang sudah dihapus; mesin orkestrasi core tetap diuji lewat test core.
  - [ ] Tulis sebagai checklist uji manual di `docs/uji/e2e.md` + test otomatis dengan agent palsu + langkah uji live `pnpm -C app e2e`.
- **Selesai kalau:** skenario lulus di Windows, hasil dicatat.
- **Butuh:** fase 2 selesai

### 4.2 Agent gelombang 2: OpenCode, Codex, Gemini
- **Langkah:**
  - [ ] Aturan status + fixture + resume untuk tiap agent. Uji sebagai orchestrator dan worker.
- **Selesai kalau:** test fixture lulus, uji manual per agent dicatat.
- **Catatan 15 Des 2026:** di PC uji hanya OpenCode yang terpasang; Gemini CLI asli tidak ada (binary `gemini` = shim Antigravity) dan Codex ditunda user. Gemini dan Codex mendapat aturan dari dokumentasi, ditandai belum diuji, sampai CLI asli terpasang dan login oleh user.
- **Butuh:** 1.7

### 4.3 Resume dan pemulihan
- **Langkah:**
  - [ ] Setelah restart core atau crash: layout pulih, agent dilanjutkan lewat resume resmi CLI kalau ada, kalau tidak ditandai berhenti dengan tombol Mulai ulang.
- **Selesai kalau:** uji kill core saat 3 agent jalan, semua pulih sesuai aturan.
- **Butuh:** 3.1

### 4.4 Performa
- **Langkah:**
  - [ ] Ukur RAM dan CPU dengan 10 terminal aktif, cek kebocoran WebView2 selama 1 jam, atur batch.
- **Selesai kalau:** angka tercatat di `docs/uji/performa.md` dan tidak ada kenaikan memori terus-menerus.
- **Butuh:** 3.1

### 4.5 Review keamanan
- **Langkah:**
  - [ ] Cek: tidak ada jalur baca kredensial, tidak ada panggilan jaringan ke provider, capabilities dan CSP, bypass mati default, IPC hanya user yang sama, log tanpa secret.
- **Selesai kalau:** semua temuan diperbaiki atau diterima user secara tertulis.
- **Butuh:** 3.1

### 4.6 Paket dan onboarding
- **Langkah:**
  - [ ] Installer Windows (NSIS/MSI), macOS (dmg), Linux (AppImage/deb). Updater ditandatangani, kunci di luar repo.
  - [ ] Pertama kali dibuka: deteksi CLI, minta user login di CLI-nya sendiri, tambah project pertama.
- **Selesai kalau:** installer Windows terpasang di mesin bersih dan alur 3.1 jalan.
- **Butuh:** 3.5

### 4.7 Rilis v1
- **Langkah:**
  - [ ] README pemakaian, changelog, tag `v1.0.0` lokal. Push dan rilis publik hanya atas perintah user.
- **Selesai kalau:** user menyetujui rilis.
- **Butuh:** 3.6

---

## Setelah v1 (belum dijadwalkan)

- Multi-mesin lewat SSH (core di mesin lain).
- Pesan antar-agent dengan alamat grup (`@all`, `@idle`).
- Plugin.
- Mode chat terstruktur (`stream-json`), hanya opt-in dengan label risiko.
- Tema terang.

### 2.17–2.22 UI/UX dari source UI upstream

Ditambahkan 2026-12-14 atas keputusan user (clean-room diubah, AGENTS.md bagian 2). Spek: [spek-ui-source.md](spek-ui-source.md). 2.17 token, motion, ikon; 2.18 beranda, tambah project, banner, sidebar; 2.19 dialog workspace dan checklist; 2.20 chat; 2.21 picker, tab, menu +; 2.22 pengaturan, halaman Agent, panel kanan, terminal. Ditunda: tab browser, editor, emulator, PR checks, ports, bots, MCP/plugin, SSH/WSL, dikte, fork/rewind, tema terang, integrasi lewat CLI resmi.
