@echo off
setlocal

call pnpm -C ui run build:tauri
if errorlevel 1 exit /b %errorlevel%

cargo fmt --all -- --check
if errorlevel 1 exit /b %errorlevel%

cargo clippy --workspace --all-targets -- -D warnings
if errorlevel 1 exit /b %errorlevel%

cargo test --workspace
if errorlevel 1 exit /b %errorlevel%

call pnpm -C ui run typecheck:tauri
if errorlevel 1 exit /b %errorlevel%

call pnpm -C ui exec vitest run --config config/vitest.config.ts src/renderer/src/tauri
if errorlevel 1 exit /b %errorlevel%

call pnpm -C ui run check:tauri-boot
if errorlevel 1 exit /b %errorlevel%

echo verify: OK
