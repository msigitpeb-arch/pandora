# Rekaman perilaku Orca: cara kerja

Diputuskan 14 Desember 2026. UI dan alur Pandora hasil Fase 2 belum cukup mendekati Orca. Penyebab utamanya: spek tampilannya terlalu tipis.

## Aturan clean-room (AGENTS.md bagian 2)

- Source repo Orca (`D:\WorkStation\Personal Project\Orca Official\orca`) **tidak dibuka, dibaca, disalin, atau diterjemahkan**, walaupun lisensinya MIT.
- Acuan yang dipakai: rekaman video dari user, pengamatan langsung app Orca yang berjalan, docs resmi, README, dan changelog.
- Melonggarkan aturan ini adalah keputusan user. Kalau dilonggarkan, AGENTS.md harus diubah dulu, dan kode yang diambil wajib membawa notice MIT.

## Alur kerja

1. User merekam **satu alur per video**, 20–40 detik, lalu menyimpannya di `.oc-reports/rekaman/` (di-ignore git). Nama file: `NN-nama-alur.mp4`, misalnya `01-chat.mp4`. Detik penting disebut di pesan atau di nama file.
2. Agent memecah video jadi frame dengan ffmpeg: rapat di detik yang ditandai, jarang di bagian lain, supaya kuota hemat.
3. Agent melengkapi detail statis (jarak, ukuran font, warna, hover/fokus, empty state) dengan mengamati app Orca langsung.
4. Hasilnya ditulis sebagai spek perilaku di `docs/plan/spek-alur-chat.md` (atau file spek per area), sedangkan token dan pola komponen masuk DESIGN.md. Frame dan video tidak di-commit.
5. Perbaikan UI dikerjakan per tiket berdasarkan spek itu, lalu dicek visual dengan harness CDP (`app/e2e`) dan dibandingkan dengan frame rekaman.

## Daftar alur yang direkam

| No | Alur | Status |
|---|---|---|
| 01 | Chat: kirim pesan, blok aktivitas, izin tool, stop, ganti model/effort | belum |
| 02 | Add project sampai worktree ditemukan | belum |
| 03 | Create worktree (Ctrl+N) dan semua field-nya | belum |
| 04 | Tab + dan split pane | belum |
| 05 | Halaman Agent dan Settings | belum |
| 06 | Sidebar: status, hover, klik kanan | belum |

Urutan bebas. Mulai dari alur yang paling jauh dari Orca (kemungkinan chat).

## Prasyarat

- `ffmpeg` terpasang (`winget install Gyan.FFmpeg`). Sudah terpasang sejak 14 Des 2026 (9.1, `C:\Users\Veng\AppData\Local\Microsoft\WinGet\Links\ffmpeg.exe`).
- Temuan uji Fase 2 (bug ACP dan 13 cacat UI) ada di vault: `Temuan Uji Fase 2 - Chat dan UI.md`.
