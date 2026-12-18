# Menjalankan satu fase penuh dengan Antigravity (agy)

Fase 1, 2, dan 3 disusun supaya bisa dikerjakan agy dari tiket pertama sampai terakhir dalam satu fase tanpa ditanya. Dokumen ini aturan mainnya. Aturan di sini menambah, tidak mengganti, AGENTS.md.

## Cara memulai

Pindah dulu ke branch fase (`git switch -c fase/<n>-<nama> main`), lalu jalankan agy di root repo dengan prompt di bagian "Prompt fase" (ganti `<N>` dan `<nama>`):

```
agy -p "<prompt fase>" --mode accept-edits --model gemini-4-hydrogen-medium --settings scripts\agy\settings.json   # macOS/Linux: scripts/agy/settings.json
```

Tanpa `--dangerously-skip-permissions`. Kalau sesi agy berhenti di tengah jalan (habis waktu, crash, konteks penuh), jalankan prompt yang sama lagi. Karena semua jejak ada di PROGRESS.md dan file tiket, agy melanjutkan dari titik terakhir.

Model: `gemini-4-hydrogen-medium`. Pakai `gemini-4-hydrogen-high` kalau satu tiket gagal dua kali di masalah yang sama.

## Prompt fase

```
Kamu mengerjakan Fase <N> (<nama>) Pandora secara penuh, tanpa bertanya ke user.
Baca dulu: AGENTS.md (semua bagian), docs/plan/AGY.md, docs/plan/PLAN.md bagian Fase <N>,
docs/plan/PROGRESS.md ("Titik lanjut"), dan file tiket aktif kalau ada.
Kerjakan tiket fase ini berurutan sampai semuanya done, mengikuti docs/plan/AGY.md.
Berhenti hanya pada kondisi di bagian "Berhenti wajib".
```

## Alur per tiket

1. Kalau "Titik lanjut" menunjuk tiket yang `paused`, lanjutkan tiket itu dari "Titik jeda". Kalau tidak, ambil tiket `todo` berikutnya di fase ini yang semua "Butuh"-nya sudah `done`.
2. Salin `TICKET_TEMPLATE.md` ke `tickets/<id>.md`, status `doing` di PROGRESS.md, commit `[<id>] mulai`.
3. Kerjakan langkah demi langkah. Setelah tiap langkah: jalankan verifikasi standar, centang langkahnya, perbarui "Titik jeda", commit `[<id>] <langkah>`. Jadi kalau sesi putus, paling banyak satu langkah yang hilang.
4. Tulis test untuk perilaku baru sebelum atau bersama kodenya. Test tidak boleh dihapus atau dilemahkan supaya lulus.
5. Tiket selesai kalau semua "Selesai kalau" terpenuhi dan verifikasi standar hijau. Isi "Verifikasi akhir", status `done` + hash commit, "Titik lanjut" ke tiket berikutnya, satu baris log. Commit `[<id>] selesai`.
6. Lanjut ke tiket berikutnya tanpa menunggu.

## Perintah shell

agy hanya boleh menjalankan perintah di `scripts/agy/settings.json`. agy mencocokkan aturan dengan baris perintah secara persis (tanpa awalan, wildcard, atau argumen tambahan), dan di mode headless satu perintah yang ditolak menghentikan seluruh run. Jadi:

- Jalankan perintah persis seperti di daftar: `scripts\verify.cmd`, `scripts\commit.cmd` (macOS/Linux: `scripts/verify.sh`, `scripts/commit.sh`), `cargo fmt --all`, `pnpm -C app install`, `git status`, `git diff`, `git log --oneline -10`.
- Jangan menjalankan perintah lain, termasuk cek versi. Informasi lain dibaca dari file.
- Commit: tulis pesan ke `.agy-commit-msg` di root repo, lalu jalankan `scripts\commit.cmd` atau `scripts/commit.sh` (stage semua perubahan, commit, hapus file pesan).
- Dependency baru: tambahkan ke `Cargo.toml` atau `app/package.json`, lalu `pnpm -C app install` atau biarkan `scripts\verify.cmd` yang mengunduh crate.
- Folder di luar repo yang boleh dibaca: vault proyek dan `~/.cargo/registry/src` (path di `settings.json` milik mesin Veng; sesuaikan di mesin lain). Membaca file lain di luar repo menggagalkan run.
- Butuh perintah lain secara tetap: tambahkan perintah lengkapnya ke `settings.json` di commit terpisah dan sebutkan di log.

## Verifikasi standar

Satu perintah tanpa argumen: `scripts\verify.cmd` (dibuat di tiket 0.1), atau `scripts/verify.sh` di macOS/Linux. Isinya:

- `cargo fmt --all -- --check`
- `cargo clippy --workspace --all-targets -- -D warnings`
- `cargo test --workspace`
- `pnpm -C app-pandora run build:tauri`, `pnpm -C app-pandora run typecheck:tauri`, `pnpm -C app-pandora exec vitest run --config config/vitest.config.ts src/renderer/src/tauri`, dan `pnpm -C app-pandora run check:tauri-boot`

Tiket boleh menambah cek sendiri, tulis di "Verifikasi akhir".

## Memutuskan sendiri

Agy tidak bertanya ke user di tengah fase. Kalau ada pilihan:

1. Pilih yang paling sesuai dengan PLAN.md, DESIGN.md, mockup `design/mockup`, dan AGENTS.md.
2. Kalau masih seimbang: pilih yang paling sederhana, paling aman untuk akun provider, dan paling mudah diubah nanti.
3. Catat di PROGRESS.md "Keputusan selama pengerjaan": tanggal, tiket, keputusan, alternatif yang ditolak, alasan. Satu baris.

Kalau langkah gagal: baca error, cari penyebab, perbaiki. Setelah tiga percobaan berbeda masih gagal, tandai langkah itu di "Belum jalan / gagal" lengkap dengan perintah dan error, kerjakan langkah lain di tiket yang tidak tergantung padanya, lalu lanjut. Tiket yang tersisa langkah gagal statusnya `blocked`, dan tiket lain yang butuh tiket itu dilewati.

## Berhenti wajib

Berhenti, isi "Titik jeda", status `blocked`, tulis alasannya di log dan di "Titik lanjut", commit, lalu selesai. Jangan cari jalan lain untuk:

1. Apa pun yang menyentuh token, cookie, API key, file kredensial, login, atau akun provider. Juga fitur yang melanggar AGENTS.md bagian 1 (OAuth, API provider, ganti akun, bypass default, telemetri).
2. Push, merge ke `main`, rebase, force, hapus branch, `git reset --hard`, `git clean`, atau menghapus kode yang bukan hasil fase ini.
3. Membaca atau menyalin source code herdr atau UI upstream.
4. Memasang software di luar dependency proyek (installer sistem, driver, global tool selain yang sudah ada), atau mengubah setting sistem dan PATH user.
5. Butuh perangkat atau OS yang tidak tersedia (mis. uji macOS/Linux): tandai "belum diuji di <OS>", jangan berhenti untuk ini.
6. Semua tiket fase sudah `done` atau `blocked`. Tulis ringkasan fase di log.

## Batasan kode

- Ikuti aturan `code-god`: kode minimal; ukuran file dan fungsi target 300/30 baris, batas keras 400/50; entry file (`main.rs`, `lib.rs` Tauri, `+layout.svelte`) hanya wiring; tanpa komentar slop (banner, emoji, narasi, mengulang kode).
- Dependency baru hanya kalau perlu, catat alasannya di tiket. Pilih crate/package yang terawat dan berlisensi permisif.
- UI (fase 2): bandingkan dengan artboard mockup yang sama sebelum menandai selesai. Warna, font, ukuran hanya dari token DESIGN.md.

## Setelah fase selesai

Orchestrator (Claude) atau user mereview satu fase sekaligus: `git log fase/<n>-<nama>`, PROGRESS.md, dan `scripts\verify.cmd`. Merge ke `main` hanya atas perintah user.
