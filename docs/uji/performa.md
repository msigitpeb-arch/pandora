# Uji performa Pandora (tiket 4.4)

## Hasil 15 Des 2026: 10 terminal aktif selama 1 jam

**Kesimpulan:** tidak ada kenaikan memori terus-menerus. Setelah pemanasan 10 menit, kemiringan memori negatif dan heap JS renderer stabil. Batch output PTY yang sudah ada (`crates/pandora-core/src/pty/io.rs`, ~16 ms atau 64 KiB) tidak perlu diubah.

### Lingkungan

- Windows 11 Pro, app dev (`pnpm -C app dev`, build debug), `PANDORA_HOME` baru, satu proyek git kecil.
- 10 tab terminal PowerShell dibuka lewat UI. Tiap pane menjalankan `while ($true) { "<waktu> pane-<n> " + ('x' * 80); Start-Sleep -Milliseconds 100 }`, jadi sekitar 10 baris per detik per terminal.
- Tanpa agent dan tanpa jaringan.
- Sampel tiap 30 detik, 120 sampel. Data mentah: `performa-2026-12-15.csv`, ringkasan: `performa-2026-12-15.summary.json`.

### Memori (working set, MB)

| Menit | Total | WebView2 | 10 shell + ConPTY | Core | App | Heap JS | Node DOM |
|---|---|---|---|---|---|---|---|
| 0 | 2048 | 1136 | 849 | 31 | 31 | 134 | 3845 |
| 10 | 1963 | 1010 | 883 | 39 | 32 | 130 | 988 |
| 20 | 2007 | 1043 | 884 | 48 | 32 | 121 | 935 |
| 30 | 2015 | 1050 | 886 | 48 | 32 | 121 | 935 |
| 40 | 1676 | 850 | 754 | 42 | 30 | 129 | 935 |
| 50 | 1568 | 770 | 733 | 35 | 30 | 126 | 935 |
| 60 | 1552 | 759 | 728 | 35 | 29 | 131 | 935 |

Kemiringan regresi setelah pemanasan (MB/menit):

| Kelompok | Kemiringan |
|---|---|
| Total | −12,25 |
| WebView2 | −7,52 |
| Core | −0,27 |
| Heap JS | +0,08 |

`leak_suspect = false`. Semua 10 pane tetap hidup sampai akhir.

### CPU (rata-rata, % dari semua core logis)

| App | Core | WebView2 | Shell |
|---|---|---|---|
| 0,27 | 0,28 | 1,16 | 0,52 |

Puncak WebView2: 4,7% di menit ke-14.

### Catatan membaca angka

- Angka adalah working set. Windows memangkas working set proses yang jendelanya tidak aktif atau diminimize, jadi penurunan di menit 35–40 kemungkinan karena itu, bukan karena memori dibebaskan. Penentu kebocoran di sini adalah heap JS dan jumlah node DOM, dan keduanya datar.
- Build dev (debug, Vite dev server). Build rilis diperkirakan lebih kecil; belum diukur.
- Sebagian besar memori adalah WebView2 dan 10 proses shell beserta ConPTY, bukan core (35 MB) atau shell Tauri (29 MB). Sebagai pembanding, spike 0.2 dengan UI lama: total 995 MB pada menit 10.
- Hanya tab aktif yang dirender oleh xterm. Uji ini tidak mengukur jank atau frame rate.

## Cara mengulang

1. Jalankan app terisolasi (lihat `docs/uji/e2e.md` bagian uji live) dengan `PANDORA_HOME` baru, lalu tambahkan satu proyek.
2. Jalankan:

```powershell
$env:PANDORA_PERF_WORKTREE = "nama-proyek-di-sidebar"
$env:PANDORA_PERF_MINUTES = "60"
pnpm -C app-pandora run perf:soak
```

Opsi lain: `PANDORA_PERF_TERMINALS` (default 10), `PANDORA_PERF_INTERVAL_SEC` (default 30), `PANDORA_PERF_OUT` (default `app-pandora/out/perf`). Hasil: `samples.csv` dan `summary.json` di folder keluaran. Jangan klik atau membuka terminal lain di app selama uji.
