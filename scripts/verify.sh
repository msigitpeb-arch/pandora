#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

pnpm -C ui run build:tauri
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
pnpm -C ui run typecheck:tauri
pnpm -C ui exec vitest run --config config/vitest.config.ts src/renderer/src/tauri
pnpm -C ui run check:tauri-boot

echo verify: OK
