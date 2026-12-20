#!/usr/bin/env bash
# Builds Pandora installers on macOS (.dmg/.app) or Linux (.deb/.AppImage) and copies them to dist/<os>/.
set -euo pipefail
cd "$(dirname "$0")/.."

NODE_MAJOR=24
PNPM_VERSION=12.18.0
LINUX_PACKAGES=(libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev
  patchelf build-essential libssl-dev libxdo-dev pkg-config curl file git)

say() { printf '\n==> %s\n' "$*"; }
fail() { printf '\nError: %s\n' "$*" >&2; exit 1; }
has() { command -v "$1" >/dev/null 2>&1; }

confirm() {
  local answer
  read -r -p "$1 [y/N] " answer || true
  [[ "$answer" =~ ^[Yy]$ ]]
}

load_toolchain_paths() {
  [ -f "$HOME/.cargo/env" ] && . "$HOME/.cargo/env"
  if [ -s "$HOME/.nvm/nvm.sh" ]; then . "$HOME/.nvm/nvm.sh"; fi
  return 0
}

ensure_xcode_tools() {
  xcode-select -p >/dev/null 2>&1 && return
  say "Xcode Command Line Tools are missing. Opening the installer."
  xcode-select --install || true
  fail "Finish the Xcode Command Line Tools install, then run this script again."
}

missing_linux_packages() {
  local pkg
  for pkg in "${LINUX_PACKAGES[@]}"; do
    dpkg -s "$pkg" >/dev/null 2>&1 || printf '%s ' "$pkg"
  done
}

ensure_linux_packages() {
  if ! has apt-get; then
    say "Not a Debian/Ubuntu system. Install the equivalents of: ${LINUX_PACKAGES[*]}"
    return
  fi
  local missing
  missing="$(missing_linux_packages)"
  [ -z "$missing" ] && return
  say "Missing system packages: $missing"
  confirm "Install them with sudo apt-get?" || fail "System packages are required."
  sudo apt-get update
  # shellcheck disable=SC2086
  sudo apt-get install -y $missing
}

ensure_git_checkout() {
  has git || fail "git is required. Install it, then run this script again."
  git rev-parse HEAD >/dev/null 2>&1 \
    || fail "This folder is not a git checkout. Clone the repo with git clone instead of downloading a ZIP."
}

ensure_rust() {
  has cargo && return
  say "Rust is not installed."
  confirm "Install Rust with the official rustup installer (https://rustup.rs)?" || fail "Rust is required."
  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal
  . "$HOME/.cargo/env"
}

ensure_node() {
  if has node; then
    local major
    major="$(node -p 'process.versions.node.split(".")[0]')"
    [ "$major" -ge "$NODE_MAJOR" ] && return
    say "Node.js $major found, Pandora needs $NODE_MAJOR or newer."
  else
    say "Node.js is not installed."
  fi
  install_node || fail "Install Node.js $NODE_MAJOR from https://nodejs.org (or nvm), then run this script again."
}

install_node() {
  if [ "$(uname -s)" = Darwin ] && has brew && confirm "Install Node.js $NODE_MAJOR with Homebrew?"; then
    brew install "node@$NODE_MAJOR" && brew link --overwrite --force "node@$NODE_MAJOR"
  elif has apt-get && confirm "Install Node.js $NODE_MAJOR from NodeSource with sudo apt-get?"; then
    curl -fsSL "https://deb.nodesource.com/setup_$NODE_MAJOR.x" | sudo -E bash -
    sudo apt-get install -y nodejs
  else
    return 1
  fi
}

ensure_pnpm() {
  if has pnpm && [[ "$(pnpm --version)" == 12.* ]]; then return; fi
  say "pnpm 12 is not installed."
  confirm "Install pnpm $PNPM_VERSION with npm?" || fail "pnpm 12 is required."
  # An old corepack shim breaks pnpm 12 (missing pnpm.cjs), so take pnpm out of corepack first.
  if has corepack; then corepack disable pnpm 2>/dev/null || true; fi
  if npm install -g "pnpm@$PNPM_VERSION"; then return; fi
  sudo npm install -g "pnpm@$PNPM_VERSION"
}

bundle_dir() {
  printf '%s/release/bundle' "${CARGO_TARGET_DIR:-target}"
}

collect_outputs() {
  local os="$1" out="dist/$1" src
  src="$(bundle_dir)"
  rm -rf "$out" && mkdir -p "$out"
  if [ "$os" = macos ]; then
    cp "$src"/dmg/*.dmg "$out"/
    cp -R "$src/macos/Pandora.app" "$out"/
  else
    cp "$src"/deb/*.deb "$src"/appimage/*.AppImage "$out"/
    chmod +x "$out"/*.AppImage
  fi
  say "Done. Installers are in $(pwd)/$out"
  ls -1 "$out"
}

build() {
  local os="$1" bundles="$2"
  say "Installing JavaScript dependencies"
  pnpm -C app install --frozen-lockfile
  pnpm -C app-pandora install --frozen-lockfile
  say "Building Pandora ($bundles). The first build can take 10-20 minutes."
  pnpm -C app bundle --bundles "$bundles"
  collect_outputs "$os"
}

main() {
  load_toolchain_paths
  case "$(uname -s)" in
    Darwin) ensure_xcode_tools; os=macos; bundles=dmg ;;
    Linux) ensure_linux_packages; os=linux; bundles=deb,appimage; export APPIMAGE_EXTRACT_AND_RUN=1 ;;
    *) fail "This script supports macOS and Linux. On Windows use pnpm -C app bundle." ;;
  esac
  ensure_git_checkout
  ensure_rust
  ensure_node
  ensure_pnpm
  build "$os" "$bundles"
}

main "$@"
