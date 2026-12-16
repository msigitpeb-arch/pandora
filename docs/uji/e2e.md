# Uji End-to-End Pandora (UI Orca)

Checklist dan panduan uji end-to-end untuk alur kerja UI Orca di Tauri dengan `pandora-core`.

## Catatan penting sebelum menjalankan

- **CLI asli dan kuota:** Uji live menjalankan binary CLI asli (`claude` dan `agy`) yang sudah login melalui terminal resmi masing-masing. Uji memakai sedikit kuota akun asli.
- **Tanpa flag bypass:** Agent dijalankan tanpa `--dangerously-skip-permissions`, `--yolo`, `--full-auto`, atau flag bypass izin lainnya (aturan keras [AGENTS.md](../../AGENTS.md)).
- **Prasyarat repo uji:** Repo git lokal uji harus sudah memiliki commit awal serta konfigurasi identitas git lokal (`git config user.name` dan `git config user.email`), kalau tidak langkah commit di panel Changes akan gagal.
- **Branch sisa worktree:** Core sengaja mempertahankan branch git saat `orch.remove` (tidak ada RPC hapus branch). Hapus branch sisa `live-wt-1` dan `live-wt-2` secara manual sebelum mengulang uji live.

## Uji otomatis

### 1. Test integrasi core (agent palsu, tanpa CLI asli / jaringan)

```powershell
cargo test -p pandora-core --test agent_parallel
```

Atau seluruh suite `pandora-core`:

```powershell
cargo test -p pandora-core
```

### 2. Uji live UI Tauri + CDP (`check:tauri-live`)

1. Jalankan app pada environment terisolasi dengan remote debugging WebView2 aktif (port `9222`) dan `CARGO_TARGET_DIR` terpisah:

```powershell
$env:PANDORA_HOME = "$env:TEMP\pandora-live-home"
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = "--remote-debugging-port=9222"
$env:CARGO_TARGET_DIR = "$env:TEMP\pandora-target-live"
pnpm -C app dev
```

Kalau port `9222` tidak pernah terbuka, cek `netsh int ipv4 show excludedportrange protocol=tcp`: setelah reboot Windows (Hyper-V/WinNAT) bisa mencadangkan rentang yang memuatnya. Pakai port lain, mis. `--remote-debugging-port=9333`, dan set `$env:PANDORA_CDP_URL = "http://127.0.0.1:9333"` untuk skrip uji live.

`PANDORA_HOME` kini juga memisahkan endpoint IPC core (named pipe di Windows / socket di Unix) dengan akhiran hash dari path tersebut, sehingga core yang di-spawn app dev maupun `pandora-cli` dengan `PANDORA_HOME` yang sama terisolasi dan tidak menyentuh instance Pandora yang sedang dipakai user.

2. Di terminal terpisah, jalankan skrip uji live (`app-orca/config/scripts/tauri-live-flow.mjs`):

```powershell
$env:PANDORA_LIVE_REPO = "D:\path\to\repo-uji"
$env:PANDORA_LIVE_AGENT = "claude"
$env:PANDORA_LIVE_AGENT2 = "agy"
$env:PANDORA_LIVE_AGENT3 = "opencode"   # langkah k; kosong = k dilewati
pnpm -C app e2e
```

3. Reset sebelum mengulang run (paling andal: `PANDORA_HOME` baru dan salinan repo uji baru tiap run penuh):
   - Salinan hasil `git clone` tidak membawa identitas git lokal. Set identitas uji di salinan (`git config user.name "Pandora Live Test"`, `git config user.email live-test@example.invalid`), kalau tidak langkah i gagal "Author identity unknown".
   - Worktree lama yang ter-pin dari run sebelumnya membuat langkah d salah target.
   - Langkah k (`k.core_restart`) membuat worktree `live-wt-k`, meluncurkan 3 agent di sana tanpa mengirim prompt, membunuh proses core, lalu memeriksa tiap agent dilanjutkan dengan flag resume atau menampilkan overlay Restart. `live-wt-k` sengaja tidak dihapus: service latar OpenCode (`opencode serve --service`) bisa menahan folder worktree tempat OpenCode diluncurkan (os error 32).
   - Hentikan app, hapus folder `PANDORA_HOME` bila ingin profil bersih.
   - Di repo uji, jalankan `git worktree prune` dan hapus branch sisa `live-wt-1` serta `live-wt-2` (`git branch -D live-wt-1 live-wt-2`).
   - File `hello.txt` yang dibuat uji dibersihkan otomatis oleh langkah `c.create_worktree`.

## Checklist uji manual

| No | Langkah | Hasil yang diharapkan | Hasil | Tanggal |
|---|---|---|---|---|
| 1 | Buka app (bila halaman Settings terbuka, klik **Back to app**; tutup onboarding bila tampil) | Sidebar workspace tampil normal tanpa layar Settings menghalangi dan tanpa error konsol | | |
| 2 | Tambah project git lewat **Add project** | Project muncul di sidebar dengan nama repo | | |
| 3 | Klik **Create worktree** pada project, buat worktree `live-wt-1`, lalu buka menu `+` dan jalankan **Claude** | Worktree `live-wt-1` muncul, tab Claude terbuka, proses `claude` berjalan tanpa flag bypass | | |
| 4 | Buat worktree kedua `live-wt-2` lewat dialog **Create worktree**, lalu buka menu `+` dan jalankan **Antigravity** (`agy`) | Worktree `live-wt-2` muncul, tab Antigravity terbuka, proses `agy` berjalan tanpa flag bypass sementara Claude di `live-wt-1` tetap hidup | | |
| 5 | Amati baris `live-wt-1` dan `live-wt-2` di sidebar | Kedua worktree menampilkan indikator status agent secara bersamaan | | |
| 6 | Di `live-wt-1`, buka menu `+` -> **New Terminal: PowerShell**, jalankan `echo hello-pandora` | Output `hello-pandora` tampil di terminal dan pane aktif di core | | |
| 7 | Buka panel kanan tab **Explorer**, buat/pilih file `hello.txt`, edit di editor, lalu buka tab **Changes** dan klik **Stage** | File tampil di Explorer, isi file terbuka di Monaco editor, dan file berpindah ke bagian Staged | | |
| 8 | Jalankan `git commit` dari terminal/agent pada worktree aktif | Panel **Changes** ter-refresh otomatis (±0,3 detik) dan entri yang sudah di-commit hilang dari daftar perubahan | | |
| 9 | Klik bergantian `live-wt-1` <-> `live-wt-2` di sidebar | Tab bar dan area utama menampilkan tab milik worktree yang sedang dipilih | | |
| 10 | Klik kanan `live-wt-2` -> **Delete** -> konfirmasi **Delete**; ulangi untuk `live-wt-1` | Kedua worktree terhapus dari sidebar, pane di dalamnya mati, dan folder worktree bersih dari disk (branch sisa dihapus manual bila perlu) | | |
