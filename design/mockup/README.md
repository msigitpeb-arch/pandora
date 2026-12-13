# Mockup UI Pandora (v7.2)

Acuan tampilan dan perilaku app. Aturan gaya (warna, font, ukuran, komponen) ada di [DESIGN.md](../../DESIGN.md). Kalau mockup dan DESIGN.md berbeda, DESIGN.md yang dipakai.

- `Main.dc.html`: seluruh app dalam satu komponen, semua halaman dan state.
- File `.dc.html` lain: satu artboard per halaman, masing-masing memanggil `Main` dengan `start-page` berbeda.
- `canvas.json`: posisi artboard di canvas.
- `check-logic.js`: tes logika tanpa browser. Jalankan `node design/mockup/check-logic.js design/mockup/Main.dc.html`.

File ini format canvas Claude dan butuh runtime canvas (`support.js`) untuk tampil. Versi yang bisa dibuka ada di artifact "Pandora UI mockup" milik pemilik repo.

## Yang dicontohkan

- Beranda: judul dithering, workspace aktif (orchestrator dan project saja), hal yang perlu perhatian.
- Orchestrator: chat dengan latar titik, keadaan kosong, bar izin, tampilan terminal polos.
- Beberapa orchestrator per project (O1 claude, O2 agy): worktree sendiri, dialog "Orchestrator baru", ganti agent lewat handoff `.pandora/handoff.md`.
- Sidebar: dikelompokkan per orchestrator, buka/tutup worker per orchestrator, bisa diperkecil ke 56px.
- Worker: terminal polos dengan input di baris prompt.
- Workflow: kanban Ready, On going, Review, Done dengan filter per orchestrator.
- Panel "Lompat ke" (Ctrl K), Notifikasi, Skills, Agent, Pengaturan.
