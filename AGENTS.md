# Aturan agent: Orca x Herdr

Berlaku untuk semua agent yang bekerja di repo ini (Claude Code, Antigravity, OpenCode, Codex, Gemini). Baca seluruhnya sebelum mengubah apa pun.

Konteks proyek dan log keputusan ada di vault Obsidian: `D:\Obsidian Vault\02 - Projects\Orca x herdr\Orca x herdr.md`. Baca note itu sebelum memulai tugas baru.

## 1. Keamanan akun provider (aturan keras)

App ini hanya menjalankan CLI resmi milik user. App tidak pernah menjadi perantara login.

- Login selalu di CLI atau app resmi (`claude`, `agy`, `codex`, `opencode`, `gemini`). Jangan membuat layar login provider atau memulai alur OAuth.
- Jangan membaca, menyimpan, menyalin, atau mengirim token, cookie, API key, atau file kredensial agent (`.credentials.json`, keyring, credential store).
- Jalankan binary resmi apa adanya lewat PTY. Jangan patch binary, memalsukan header atau user-agent, atau menyamar sebagai client resmi.
- Jangan memanggil API provider dengan token user, termasuk untuk usage polling atau cek kuota.
- Tidak ada fitur ganti akun atau auto-switch akun.
- Jangan me-route login langganan lewat proxy atau router.
- Mode chat terstruktur memakai binary resmi apa adanya (`claude` stream-json, `codex app-server`, ACP). Keputusan user 20 Des 2026: chat Claude dan Codex default on; risikonya dijelaskan sekali lewat popup saat chat pertama dipakai, dan toggle-nya tetap terlihat di Settings > Chat UI untuk mematikan. Agent SDK atau jalur lain di luar binary resmi tetap opt-in dengan label risiko.
- Default izin agent aman: tanpa flag bypass (`--dangerously-skip-permissions`, `--yolo`, dll.) kecuali user menyalakannya sendiri.
- Tanpa telemetri, kecuali opt-in.

Kalau sebuah keputusan (dari user atau usulan agent) berisiko membuat akun provider di-suspend atau di-banned, berhenti. Jelaskan aturan yang dilanggar, provider mana, dan risikonya, lalu tanyakan ulang sampai user mengonfirmasi secara eksplisit atau mengganti keputusannya. Persetujuan sebelumnya tidak berlaku untuk keputusan berisiko berikutnya.

## 2. Kode pihak ketiga (Orca dan herdr)

Keputusan user 14 Des 2026: UI/UX Pandora mengikuti Orca 1:1. Renderer React Orca dibawa ke Pandora dan dijalankan di webview Tauri; backend Electron/Node diganti core Rust Pandora.

- Orca (MIT) boleh dibaca, disalin, diubah, dan diporting oleh semua agent yang bekerja di repo ini. Syarat: teks lisensi MIT dan copyright Orca disimpan di `THIRD_PARTY_NOTICES.md` dan di folder kode yang berasal dari Orca, dan file yang disalin tetap menyebut asalnya di `THIRD_PARTY_NOTICES.md`.
- Source Orca ada di `D:\WorkStation\Personal Project\Orca Official\orca`. Folder installer Orca tidak dipakai.
- herdr: tetap jangan membuka, membaca, menyalin, atau menerjemahkan source code-nya.
- Nama, logo, dan aset merek Orca tidak dipakai di produk: semua teks "Orca", logo, ikon app, dan aset merek diganti Pandora. Ikon dari library open source diambil dari paketnya.
- Fitur Orca yang berisiko ke akun provider (pemilih/ganti akun, meter usage yang memanggil API provider, judul atau nama branch lewat panggilan LLM tersembunyi, login/OAuth di app) ikut dibawa tetapi default mati sampai user memutuskan satu per satu. Bagian 1 tetap berlaku untuk keputusan itu.
- Kode yang disalin tetap tunduk pada bagian 3 (ukuran file dan fungsi): file Orca yang melewati batas dipecah saat dibawa.

## 3. Standar kode

- Kode minimal: hanya yang diminta, tanpa fitur atau abstraksi spekulatif.
- Ukuran: target 300 baris per file dan 30 baris per fungsi. Batas keras 400 dan 50.
- Entry file (mis. `main.rs`, `main.ts`) hanya berisi wiring.
- Tanpa komentar slop: tidak ada banner, emoji, narasi, atau komentar yang mengulang kode.
- Tidak ada secret di repo. `.env` tidak di-commit.

## 4. Git

- Setiap perubahan di-commit ke git lokal dengan pesan yang jelas: apa yang diubah dan kenapa.
- Jangan push, merge, atau force tanpa perintah user.
- Setelah perubahan fungsional atau arsitektur, perbarui note proyek di vault.

## 5. Plan, progres, dan jeda

Plan end to end ada di `docs/plan/PLAN.md`. Status kerja hanya di `docs/plan/PROGRESS.md`. Pekerjaan boleh dijeda di mana saja, termasuk di tengah tiket, jadi setiap agent wajib meninggalkan jejak yang cukup untuk agent berikutnya.

**Saat mulai sesi:**
1. Baca bagian "Titik lanjut" di `PROGRESS.md`, lalu file tiket aktif `docs/plan/tickets/<id>.md`, terutama "Titik jeda".
2. Jalankan "Cek cepat sebelum lanjut" dari tiket. Kalau hasilnya beda dengan catatan, tulis bedanya di "Catatan" tiket dulu, baru lanjut.
3. Pastikan berada di branch yang tertulis di "Titik lanjut".

**Saat mulai tiket baru:** salin `docs/plan/TICKET_TEMPLATE.md` ke `docs/plan/tickets/<id>.md`, ubah status tiket di `PROGRESS.md` jadi `doing`.

**Branch dan commit:**
- `main` satu-satunya branch jangka panjang (keputusan user 16 Des 2026, mengikuti repo Orca). Kerja di branch pendek per tiket atau fitur dari `main`: `feat/<id>-<nama>` (mis. `feat/4.5-review-keamanan`). Merge ke `main` setelah CI hijau, atas perintah user. Setelah merge, branch dihapus dari remote.
- Branch lama `fase/0..3` sudah digabung ke `main` dan dihapus dari GitHub; salinan lokal disimpan.
- Pesan commit diawali id tiket: `[1.3] PTY manager: resize dan kill`. Commit setengah jadi diawali `[1.3][wip]`.
- Setiap commit harus tetap build. Kalau belum bisa, simpan di commit `[wip]` dan tulis di "Belum jalan / gagal".

**Saat berhenti (jeda, akhir sesi, atau konteks hampir habis), wajib:**
1. Isi "Titik jeda" di file tiket.
2. Perbarui "Titik lanjut" di `PROGRESS.md` (tiket aktif, branch, langkah berikutnya) dan status tiket (`paused` atau `blocked`).
3. Tambah satu baris di "Log" `PROGRESS.md`.
4. Commit semua itu bersama kodenya. Jangan meninggalkan perubahan tanpa commit.

**Saat tiket selesai:** semua langkah tercentang, "Verifikasi akhir" terisi, status `done` dengan hash commit, "Titik lanjut" menunjuk tiket berikutnya. Keputusan yang memengaruhi tiket lain dicatat di "Keputusan selama pengerjaan". Akhir fase: catat ringkasannya di vault (`Orca x herdr.md`, bagian Repo).

**Kalau spek salah atau kurang:** jangan menyimpang diam-diam. Catat di tiket, ubah `PLAN.md` dalam commit terpisah, dan sebutkan di log. Keputusan yang berisiko ke akun provider tetap mengikuti bagian 1.
