# Builds the Pandora NSIS installer on Windows and copies it to dist\windows\.
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)

$NodeMajor = 24
$PnpmVersion = '12.18.0'

function Say($msg) { Write-Host "`n==> $msg" }
function Fail($msg) { throw $msg }
function Has($cmd) { [bool](Get-Command $cmd -ErrorAction SilentlyContinue) }

function Confirm-Step($question) {
    (Read-Host "$question [y/N]") -match '^[Yy]$'
}

function Update-SessionPath {
    $machine = [Environment]::GetEnvironmentVariable('Path', 'Machine')
    $user = [Environment]::GetEnvironmentVariable('Path', 'User')
    $env:Path = "$env:Path;$machine;$user;$env:USERPROFILE\.cargo\bin"
}

function Install-WithWinget($id, $name) {
    if (-not (Has winget)) { Fail "$name is required. Install it, then run this script again." }
    if (-not (Confirm-Step "Install $name with winget ($id)?")) { Fail "$name is required." }
    winget install --id $id -e --accept-package-agreements --accept-source-agreements
    Update-SessionPath
}

function Confirm-Git {
    if (-not (Has git)) { Install-WithWinget 'Git.Git' 'Git' }
    git rev-parse HEAD *> $null
    if ($LASTEXITCODE -ne 0) {
        Fail 'This folder is not a git checkout. Clone the repo with git clone instead of downloading a ZIP.'
    }
}

function Confirm-Rust {
    if (Has cargo) { return }
    Say 'Rust is not installed.'
    Install-WithWinget 'Rustlang.Rustup' 'Rust (rustup)'
    rustup default stable
}

function Confirm-Node {
    if (Has node) {
        $major = [int]((node --version).TrimStart('v').Split('.')[0])
        if ($major -ge $NodeMajor) { return }
        Say "Node.js $major found, Pandora needs $NodeMajor or newer."
    }
    Install-WithWinget 'OpenJS.NodeJS.LTS' "Node.js $NodeMajor+"
}

function Confirm-Pnpm {
    if ((Has pnpm) -and ((pnpm --version) -like '12.*')) { return }
    Say 'pnpm 12 is not installed.'
    if (-not (Confirm-Step "Install pnpm $PnpmVersion with npm?")) { Fail 'pnpm 12 is required.' }
    # An old corepack shim breaks pnpm 12 (missing pnpm.cjs), so take pnpm out of corepack first.
    if (Has corepack) { corepack disable pnpm 2>$null }
    npm install -g "pnpm@$PnpmVersion"
    if ($LASTEXITCODE -ne 0) { Fail 'npm could not install pnpm.' }
}

function Assert-Ok($label) {
    if ($LASTEXITCODE -ne 0) { Fail "$label failed (exit $LASTEXITCODE)." }
}

function Build-Installer {
    Say 'Installing JavaScript dependencies'
    pnpm -C app install --frozen-lockfile; Assert-Ok 'pnpm install (app)'
    pnpm -C app-pandora install --frozen-lockfile; Assert-Ok 'pnpm install (app-pandora)'
    Say 'Building Pandora (nsis). The first build can take 10-20 minutes.'
    pnpm -C app bundle --bundles nsis; Assert-Ok 'Tauri build'
    $target = if ($env:CARGO_TARGET_DIR) { $env:CARGO_TARGET_DIR } else { 'target' }
    $out = 'dist\windows'
    New-Item -ItemType Directory -Force $out | Out-Null
    Copy-Item "$target\release\bundle\nsis\*.exe" $out -Force
    Say "Done. Installer is in $(Resolve-Path $out)"
    Get-ChildItem $out -Filter *.exe | ForEach-Object Name
}

Update-SessionPath
Confirm-Git
Confirm-Rust
Confirm-Node
Confirm-Pnpm
Build-Installer
