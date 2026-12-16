#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

pnpm -C app-orca run build:tauri
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
pnpm -C app-orca run typecheck:tauri
pnpm -C app-orca exec vitest run --config config/vitest.config.ts src/renderer/src/tauri
pnpm -C app-orca run check:tauri-boot

echo verify: OK
