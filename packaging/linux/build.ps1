$ErrorActionPreference = 'Stop'

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$DistDir = Join-Path $RepoRoot 'dist\linux'
$ImageName = 'pandora-linux-builder'

New-Item -ItemType Directory -Force -Path $DistDir | Out-Null

docker build -t $ImageName -f (Join-Path $PSScriptRoot 'Dockerfile') $RepoRoot
if ($LASTEXITCODE -ne 0) {
    exit $LASTEXITCODE
}

$ContainerScript = @'
set -euo pipefail
mkdir -p /work
set +e
tar -C /src \
  --warning=no-file-changed \
  --exclude='node_modules' \
  --exclude='target' \
  --exclude='target-e2e' \
  --exclude='dist' \
  --exclude='app-pandora/out' \
  --exclude='app/src-tauri/binaries' \
  -cf - . | tar -C /work -xf -
tar_status=("${PIPESTATUS[@]}")
set -e
if [ "${tar_status[0]}" -ne 0 ] && [ "${tar_status[0]}" -ne 1 ]; then
  exit "${tar_status[0]}"
fi
if [ "${tar_status[1]}" -ne 0 ]; then
  exit "${tar_status[1]}"
fi
cd /work
git config --global --add safe.directory /work
pnpm -C app install --frozen-lockfile
pnpm -C app-pandora install --frozen-lockfile
pnpm -C app bundle --bundles deb,appimage
mkdir -p /out
find /target/release/bundle/deb -maxdepth 1 -type f -name '*.deb' -exec cp -v {} /out/ \;
find /target/release/bundle/appimage -maxdepth 1 -type f -name '*.AppImage' -exec cp -v {} /out/ \;
'@ -replace "`r`n", "`n"

docker run --rm `
    -e CARGO_TARGET_DIR=/target `
    -v "${RepoRoot}:/src:ro" `
    -v "${DistDir}:/out" `
    -v "pandora-linux-cargo:/usr/local/cargo/registry" `
    -v "pandora-linux-target:/target" `
    $ImageName `
    bash -c $ContainerScript

if ($LASTEXITCODE -ne 0) {
    exit $LASTEXITCODE
}
