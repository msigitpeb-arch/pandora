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
- Mode chat terstruktur (`stream-json` / Agent SDK) hanya opt-in dengan label risiko. Default-nya terminal.
- Default izin agent aman: tanpa flag bypass (`--dangerously-skip-permissions`, `--yolo`, dll.) kecuali user menyalakannya sendiri.
- Tanpa telemetri, kecuali opt-in.

Kalau sebuah keputusan (dari user atau usulan agent) berisiko membuat akun provider di-suspend atau di-banned, berhenti. Jelaskan aturan yang dilanggar, provider mana, dan risikonya, lalu tanyakan ulang sampai user mengonfirmasi secara eksplisit atau mengganti keputusannya. Persetujuan sebelumnya tidak berlaku untuk keputusan berisiko berikutnya.

## 2. Clean-room

Repo ini ditulis dari nol. herdr (Apache 2.0) dan Orca (MIT) hanya menjadi acuan perilaku.

- Jangan membuka, membaca, menyalin, atau menerjemahkan source code herdr atau Orca.
- Acuan yang boleh dipakai: spek perilaku di vault, README, docs resmi, dan changelog.
- Jangan memakai nama atau logo "Orca" dan "herdr" untuk produk. "Orca x Herdr" hanya nama kerja.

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
