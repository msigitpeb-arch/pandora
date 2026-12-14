# E2E Test Pandora (Skenario A)

Menjalankan aplikasi Pandora sungguhan (`pandora-app` + `pandora-core`) di lingkungan terisolasi dan mengendalikan WebView2 lewat Playwright CDP.

## Prasyarat

- Agent CLI resmi (default `agy`) sudah terpasang dan login di mesin lokal.
- Test ini memakai **agent sungguhan dan kuota user**.
- Repo git, `PANDORA_HOME`, `PANDORA_SOCKET`, dan profil WebView2 dibuat sementara di `os.tmpdir()` dan dihapus setelah selesai, sehingga tidak menyentuh data Pandora milik user.

## Cara menjalankan

```sh
pnpm -C app e2e
```

## Variabel lingkungan

- `E2E_AGENT`: ID agent yang dipilih saat membuat workspace (default: `agy`).
- `E2E_KEEP=1`: Pertahankan folder sementara di `os.tmpdir()` setelah teardown untuk debugging.

## Output

Log per langkah dicetak ke stdout dan screenshot tiap langkah disimpan di `app/e2e-artifacts/<timestamp>/`.
