# Spek perilaku: alur project, workspace, dan chat

Sumber: pengamatan langsung app UI upstream 1.4.308 (UI dan daftar proses OS) dan dokumentasi resminya, 14 Desember 2026. Tidak ada source code yang dibaca. Dokumen ini acuan perilaku untuk Pandora, bukan desain final.

## 1. Add project

- Layar kosong: tombol "Add project" dan "Create workspace", plus daftar shortcut.
- Modal "Add a project": Host (lokal), "Browse folder" (dialog folder bawaan OS), "Clone from URL", "Create new project".
- Setelah folder dipilih, worktree yang sudah ada ditemukan dan disembunyikan, dengan kartu "Hiding N discovered worktrees" serta pilihan Keep hidden / Show.
- Kartu saran "Add a setup script": perintah yang dijalankan saat worktree baru dibuat. Script menerima path root, path worktree, dan nama workspace lewat env.

## 2. Create worktree (Ctrl+N)

| Field | Perilaku |
|---|---|
| Project | Combobox project, dengan "Add project" (submenu Browse/Clone/Create) dan "Manage projects" |
| Run on | Local; SSH dan remote tidak dipakai di Pandora |
| Create From, tab Smart | Satu input: nama, nomor issue/PR, branch, atau URL |
| Tab GitHub | Cari PR dan issue (integrasi; Pandora menunda) |
| Tab Branch | Cari branch lokal dan remote, lalu memakainya sebagai titik awal |
| Tab Name | Nama workspace |
| Base | Picker `origin/main (default)` dengan daftar semua branch |
| Agent | Picker dengan rel ikon agent (paling atas: terminal kosong), daftar model, kolom Effort (Default/Low/Medium/High/Extra high/Max), toggle Fast, dan "Open in: Chat / Terminal" |
| Advanced | Branch (Auto), Nest under (workspace induk, hanya pengelompokan sidebar), Note, Checkout (Full atau preset sparse) |
| Footer | Toggle "Create more", tombol Create dengan Ctrl+Enter |

- Nama kosong: nama acak otomatis. Nama branch ikut nama workspace.
- Setelah pesan chat pertama, nama workspace dan branch yang dibuat otomatis diganti ringkasan pesan, misalnya "albatross" menjadi "Docs readme project summary". Nama yang diketik user tidak diganti.

## 3. Agent settings

- Default agent untuk workspace baru, dan izin global.
- Per agent: mode Chat/CLI, toggle aktif, Command (binary), Model, Effort, Permissions (ikut global atau override), Arguments, Environment.
- Ada daftar "Available to install" untuk agent yang belum terpasang.

## 4. Tab baru (+)

- Rel atas: terminal, browser, file, dan lain-lain. Di bawahnya daftar agent.
- Pilih agent membuka submenu model, slider effort, prompt opsional, lalu "Launch chat" atau "Launch terminal".

## 5. Chat: mekanisme (dari daftar proses)

Proses agent baru dijalankan saat pesan pertama dikirim, bukan saat tab dibuka. Satu proses melayani satu chat, berjalan di folder worktree.

| Agent | Perintah yang dijalankan app |
|---|---|
| Antigravity | `agy acp [--dangerously-skip-permissions] --add-dir <scratch> --app-data-dir <sesi>` |
| Claude Code | `claude --output-format stream-json --input-format stream-json --verbose --include-partial-messages --model=<model> --permission-prompt-tool=stdio --setting-sources=user,project,local --session-id=<uuid> --replay-user-messages [--dangerously-skip-permissions]` |
| OpenCode, Gemini, dll. | Mode ACP masing-masing (mis. `opencode acp`) |

- ACP: JSON-RPC lewat stdio (`initialize`, `session/new`, `session/prompt`, `session/update`, `session/request_permission`, `session/cancel`).
- Claude stream-json: pesan user dikirim sebagai JSON per baris ke stdin, event (pesan, tool, hasil) dibaca dari stdout. `--permission-prompt-tool=stdio` membuat permintaan izin datang lewat stdout dan dijawab lewat stdin.
- Login tetap milik CLI. App tidak menyentuh token.

## 6. Chat: tampilan

- Empty state "Start a chat with <Agent>".
- Bubble user di kanan.
- Saat jalan: "Sending to <Agent>…", lalu baris aktivitas.
- Setelah selesai: blok "Worked for Ns" yang bisa dibuka berisi langkah tool (mis. "Read 1 file"), jawaban markdown, dan aksi copy, retry, fork, plus jam.
- Composer: placeholder "Ask anything, @ to mention files, / for commands"; tombol + (lampiran) dan izin; pill model+effort; tombol kirim yang berubah jadi stop.
- Footer composer: workspace, branch, dan akun.
- Judul tab chat diambil dari pesan pertama.

## 7. Perbedaan yang disengaja di Pandora (AGENTS.md bagian 1)

- Default izin aman: tanpa `--dangerously-skip-permissions`. Permintaan izin tampil sebagai kartu di chat. Bypass hanya kalau user menyalakannya per agent.
- Tidak ada usage meter yang memanggil API provider. UI upstream memanggil endpoint usage provider dengan token login; Pandora tidak.
- Claude chat (stream-json) hanya opt-in dengan label risiko, menunggu keputusan user.
- Tanpa SSH/remote, tanpa integrasi GitHub/Linear/Jira di tahap ini.
