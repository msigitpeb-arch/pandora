@echo off
setlocal

call pnpm -C app build
if errorlevel 1 exit /b %errorlevel%

cargo fmt --all -- --check
if errorlevel 1 exit /b %errorlevel%

cargo clippy --workspace --all-targets -- -D warnings
if errorlevel 1 exit /b %errorlevel%

cargo test --workspace
if errorlevel 1 exit /b %errorlevel%

call pnpm -C app check
if errorlevel 1 exit /b %errorlevel%

call pnpm -C app test
if errorlevel 1 exit /b %errorlevel%

call pnpm -C app lint
if errorlevel 1 exit /b %errorlevel%

echo verify: OK
