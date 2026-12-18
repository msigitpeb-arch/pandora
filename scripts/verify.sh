#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

pnpm -C app-pandora run build:tauri
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
pnpm -C app-pandora run typecheck:tauri
pnpm -C app-pandora exec vitest run --config config/vitest.config.ts src/renderer/src/tauri
pnpm -C app-pandora run check:tauri-boot

echo verify: OK
