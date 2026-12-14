# E2E Test Pandora

Menjalankan aplikasi Pandora sungguhan (`pandora-app` + `pandora-core` + `pandora-cli`) di lingkungan terisolasi dan mengendalikan WebView2 lewat Playwright CDP.

## Prasyarat

- Agent CLI resmi (default `agy`) sudah terpasang dan login di mesin lokal.
- Test ini memakai **agent sungguhan dan kuota user**.
- Repo git, `PANDORA_HOME`, `PANDORA_SOCKET`, dan profil WebView2 dibuat sementara di `os.tmpdir()` dan dihapus setelah selesai, sehingga tidak menyentuh data Pandora milik user.

## Cara menjalankan

```sh
pnpm -C app e2e
```

## Skenario

- `chat` (default): alur UI chat (beranda, dialog Tambah project, `pandora-cli project add` + banner worktree ditemukan, Buat workspace mode Chat, kirim `PANDORA_OK`, judul tab otomatis, picker model composer, dan blok tool perintah `git status`).
- `terminal`: skenario lama (renderer DOM, workspace terminal, prompt `PANDORA_OK`, edit `hitung.py`, dan tab Perubahan).

## Variabel lingkungan

- `E2E_SCENARIO`: Skenario yang dijalankan (`chat` atau `terminal`, default: `chat`).
- `E2E_AGENT`: ID agent yang dipilih saat membuat workspace (default: `agy`).
- `E2E_KEEP=1`: Pertahankan folder sementara di `os.tmpdir()` setelah teardown untuk debugging.

## Output

Log per langkah dicetak ke stdout dan screenshot tiap langkah disimpan di `app/e2e-artifacts/<timestamp>/`.
