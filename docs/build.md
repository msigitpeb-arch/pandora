# Build dan Packaging Pandora

Panduan membangun installer **Pandora** (`1.0.0-beta.4`).

## Prasyarat Umum

- **Rust** stable (`rustup`)
- **Node.js** 24
- **pnpm** 12 (`corepack enable`)
- **Docker Desktop** (khusus build Linux dari Windows)

Sebelum build pertama kali di mesin lokal:

```powershell
pnpm -C app install --frozen-lockfile
pnpm -C app-pandora install --frozen-lockfile
```

## Build sekali klik (Windows, macOS, Linux)

Repo harus hasil `git clone` (build frontend membaca `git rev-parse HEAD`); folder dari ZIP tidak bisa di-build. Di root repo ada tiga peluncur:

- **Windows:** double-click `build-windows.cmd` (memanggil `scripts/build-windows.ps1`). Hasil: `dist\windows\*.exe`. Git, Rust, dan Node yang belum ada ditawarkan untuk dipasang lewat `winget`. Rust MSVC butuh Visual Studio Build Tools (workload C++); kalau link gagal, pasang itu dulu.
- **macOS:** double-click `build-macos.command` di Finder. Hasil: `dist/macos/*.dmg` dan `dist/macos/Pandora.app` (arsitektur Mac itu sendiri). Kalau Gatekeeper menolak file yang diunduh, klik kanan → **Open**, atau jalankan `xattr -d com.apple.quarantine build-macos.command`.
- **Linux:** double-click `build-linux.sh` lalu pilih **Run** (Nautilus: aktifkan *Allow executing file as program*), atau jalankan `./build-linux.sh` dari terminal. Hasil: `dist/linux/*.deb` dan `dist/linux/*.AppImage`.

Peluncur macOS dan Linux memanggil `scripts/build-unix.sh`. Skrip mengecek Xcode Command Line Tools (macOS) atau paket WebKitGTK lewat `apt-get` (Debian/Ubuntu), Rust, Node.js 24+, dan pnpm 12. Yang belum ada ditawarkan untuk dipasang (rustup resmi, Homebrew atau NodeSource untuk Node, npm untuk pnpm) dan baru dipasang setelah dijawab `y`. Distro non-Debian harus memasang paket sistemnya sendiri.

## Sidecar (`pandora-core` & `pandora`)

Sidecar (`pandora-core` dan `pandora`) **hanya dibangun saat bundling rilis** menggunakan `app/src-tauri/tauri.release.conf.json` (dipanggil lewat `pnpm -C app bundle`). Konfigurasi default `app/src-tauri/tauri.conf.json` tidak menyertakan `externalBin` maupun build sidecar, sehingga `pnpm -C app dev`, `cargo test --workspace`, dan CI verify tetap berjalan tanpa memerlukan file di `app/src-tauri/binaries/`.

`beforeBuildCommand` di `app/src-tauri/tauri.release.conf.json` otomatis menjalankan:

1. `pnpm -C ../app-pandora build:tauri`
2. `node ../scripts/build-sidecars.mjs`

Skrip `scripts/build-sidecars.mjs` membangun `pandora-core` dan `pandora-cli` dalam mode `--release` (menghormati `CARGO_TARGET_DIR` dan `TAURI_ENV_TARGET_TRIPLE`), lalu menyalin binary ke `app/src-tauri/binaries/<nama>-<triple>[.exe]` (di-ignore git).

## 1. Windows (NSIS `.exe`)

Dijalankan langsung di Windows:

```powershell
pnpm -C app bundle
```

(atau `pnpm -C app bundle --bundles nsis`; `app/src-tauri/tauri.windows.conf.json` sudah membatasi target Windows ke `nsis`).

- **Lokasi hasil:** `<CARGO_TARGET_DIR atau target>/release/bundle/nsis/` (berisi `Pandora_1.0.0-beta.1_x64-setup.exe`)
- **Catatan MSI:** target `msi` sengaja tidak dipakai karena WiX/MSI menolak format versi pre-release (`1.0.0-beta.1`).

## 2. Linux (`.deb` & `.AppImage` via Docker)

Dari root repo di Windows:

```powershell
.\packaging\linux\build.ps1
```

Skrip ini membangun image dari `packaging/linux/Dockerfile` (Ubuntu 22.04 + dependensi Tauri v2, Rust stable, Node 24, pnpm 12.18.0), me-mount repo secara read-only (`/src:ro`), menyalin source ke `/work`, memakai volume terpisah untuk Cargo & target agar tidak bentrok dengan `node_modules`/`target` Windows, lalu menjalankan `pnpm -C app bundle --bundles deb,appimage`.

- **Lokasi hasil:** `dist/linux/*.deb` dan `dist/linux/*.AppImage`

## 3. macOS (`.dmg` via GitHub Actions)

Build macOS menggunakan workflow `.github/workflows/release.yml` (matrix `macos-latest` untuk `aarch64-apple-darwin` dan cross-compile `x86_64-apple-darwin`).

> **Catatan:** Workflow GitHub Actions baru dapat berjalan setelah repo GitHub dibuat dan branch/tag di-push oleh user.

Cara memicu:
- Push tag versi (mis. `git tag v1.0.0-beta.4 && git push origin v1.0.0-beta.4`), atau
- Jalankan manual dari tab **Actions → Release Bundles → Run workflow** (`workflow_dispatch`).

- **Lokasi hasil:** Unduh artifact `pandora-macos-arm64` dan `pandora-macos-x64` (`.dmg`) dari halaman run GitHub Actions. Workflow ini tidak membuat GitHub Release otomatis dan tidak melakukan signing.

### Build lokal di Mac

Diuji 16 Des 2026 di Apple Silicon (Node 26, pnpm 12.26, Rust 1.99). Butuh Xcode Command Line Tools.

```bash
pnpm -C app install --frozen-lockfile
pnpm -C app-pandora install --frozen-lockfile
pnpm -C app bundle --bundles dmg
```

Hasil: `target/release/bundle/dmg/Pandora_<versi>_aarch64.dmg`. Untuk Mac Intel tambahkan `--target x86_64-apple-darwin` (perlu `rustup target add x86_64-apple-darwin`); hasil di `target/x86_64-apple-darwin/release/bundle/dmg/`.

Kalau `pnpm` gagal dengan `Cannot find module .../pnpm.cjs`, corepack Anda lebih lama dari pnpm 12 (yang memakai `pnpm.mjs`). Corepack 0.37 pun masih gagal; pasang pnpm tanpa corepack: `corepack disable pnpm && npm i -g pnpm@12.18.0`.

## Catatan Installer Unsigned

Karena seluruh installer berstatus **unsigned**:

- **Windows (SmartScreen):** Saat menjalankan installer atau aplikasi pertama kali, jika muncul peringatan *Windows protected your PC*, klik **More info** → **Run anyway**.
- **macOS (Gatekeeper):** Setelah menyalin `Pandora.app` ke `/Applications`, buka dengan **klik kanan → Open** pada peluncuran pertama, atau hapus atribut karantina lewat Terminal:
  ```bash
  xattr -dr com.apple.quarantine /Applications/Pandora.app
  ```

## Updater

Workflow `.github/workflows/release.yml` dapat menerbitkan artefak pembaruan bertanda tangan (`createUpdaterArtifacts` aktif lewat `app/src-tauri/tauri.updater.conf.json` hanya di CI; build lokal tetap berjalan tanpa signing key).

1. **Buat pasangan kunci di luar repo:**
   ```powershell
   pnpm -C app tauri signer generate -w <path-di-luar-repo>\pandora.key
   ```
   Jangan pernah menyimpan private key atau password di dalam repo.
2. **Simpan GitHub Secrets** di repository (`Settings → Secrets and variables → Actions`):
   - `TAURI_SIGNING_PRIVATE_KEY`: isi file private key.
   - `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`: password kunci tersebut.
3. **Pasang public key** hasil generate ke `plugins.updater.pubkey` di `app/src-tauri/tauri.conf.json` (sudah terpasang 21 Des 2026, key id `7200037407A267A5`; ganti hanya kalau kunci dibuat ulang).
4. **Rilis tag `v*`:** job `publish` membuat **draft** GitHub Release berisi semua installer, file `.sig`, dan `latest.json` (dibuat oleh `scripts/updater-manifest.mjs`). Terbitkan draft tersebut sebagai **normal release** (bukan prerelease) agar endpoint `releases/latest/download/latest.json` dapat diakses oleh aplikasi. Sampai kedua GitHub Secrets (`TAURI_SIGNING_PRIVATE_KEY` dan `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`) tersedia, build `Release Bundles` yang dipicu tag akan gagal (karena `createUpdaterArtifacts` membutuhkan private key), dan versi pada tag harus sama persis dengan `version` di `app/src-tauri/tauri.conf.json`.
5. **Catatan dukungan platform:** paket `.deb` tidak mendukung self-update otomatis; pembaruan otomatis didukung pada NSIS (`.exe`), AppImage, dan macOS (`.app.tar.gz`).

## Lokasi Data Aplikasi

Secara default, core menyimpan `pandora.db`, `worktrees/`, dan `logs/` di folder data lokal berdasarkan identifier `app.pandora.desktop` (dapat di-override dengan environment variable `PANDORA_HOME`):

- **Windows:** `%LOCALAPPDATA%\app.pandora.desktop`
- **Linux:** `~/.local/share/app.pandora.desktop` (atau `$XDG_DATA_HOME/app.pandora.desktop`)
- **macOS:** `~/Library/Application Support/app.pandora.desktop`

> **Catatan migrasi:** Data lama di `%LOCALAPPDATA%\Pandora` (dari build dev sebelum beta) tidak dipindah otomatis. Pindahkan secara manual bila masih diperlukan.
