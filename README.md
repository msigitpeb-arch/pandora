<div align="center">

<img src="app/src-tauri/icons/128x128.png" alt="Pandora" width="96" height="96" />

# Pandora

Run many coding agents side by side, each in its own worktree, using the official CLIs you already signed in to.

[![CI](https://github.com/msigitpeb-arch/pandora/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/msigitpeb-arch/pandora/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/msigitpeb-arch/pandora?include_prereleases&label=release)](https://github.com/msigitpeb-arch/pandora/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Platforms](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-lightgrey)

[Download](https://github.com/msigitpeb-arch/pandora/releases) · [Build from source](docs/build.md) · [Security](.github/SECURITY.md)

</div>

## Features

| Feature | What it does |
|---|---|
| Worktree per task | Each workspace gets its own git worktree, so agents never edit the same checkout. |
| Terminals that survive | Terminals live in a background Rust core. Closing the window or restarting the app keeps sessions running. |
| Any agent, any model | Start Claude Code, Antigravity, OpenCode, Codex or Gemini CLI in a tab. Pick the model per agent in Settings. |
| Chat mode | Structured chat for Antigravity and OpenCode over ACP. Claude chat is opt-in behind a risk notice. |
| Permission prompts stay yours | Pandora never answers a permission prompt for you. Full access is off until you turn it on per agent. |
| Git panel | Status, diff, stage, commit, pull and push for every worktree. Changes made by agents show up within a second. |
| Editor and file tree | Open, edit and search files inside the project and its worktrees. |
| Agent status | See which agents are working, waiting on you, or done. |
| Recovery | If the core stops, the app restarts it and resumes agents with their official resume flag. |
| `pandora` CLI | Script projects, worktrees and agents from your own shell. |

## Supported agents

| Agent | Terminal | Chat |
|---|---|---|
| Claude Code (`claude`) | Yes | Opt-in |
| Antigravity (`agy`) | Yes | Yes |
| OpenCode (`opencode`) | Yes | Yes |
| Codex (`codex`) | Yes | No |
| Gemini CLI (`gemini`) | Yes | No |

Codex and Gemini CLI status detection follows their documentation and has not been tested against the real CLIs yet.

## Install

Download the installer for your platform from [Releases](https://github.com/msigitpeb-arch/pandora/releases):

- Windows: `Pandora_<version>_x64-setup.exe`
- macOS: `.dmg` for Apple Silicon (`aarch64`) or Intel (`x64`)
- Linux: `.deb` or `.AppImage`

Builds are not signed yet.

- Windows: if SmartScreen shows "Windows protected your PC", choose **More info → Run anyway**.
- macOS: right-click `Pandora.app` and choose **Open** the first time, or run `xattr -dr com.apple.quarantine /Applications/Pandora.app`.
- Linux AppImage: `chmod +x Pandora_*.AppImage` before running it.

Install and sign in to each agent CLI yourself first. Pandora only runs them.

## Account safety

Pandora is a launcher, not a client of any provider.

- Sign-in always happens in the official CLI. Pandora has no login screen and no OAuth flow.
- Pandora never reads, stores or sends tokens, cookies, API keys or credential files.
- Pandora never calls a provider API, including for usage or quota.
- There is no account switching.
- No telemetry.

The full rules are in [AGENTS.md](AGENTS.md).

## Developing

Requirements: Rust stable (with `rustfmt` and `clippy`), Node.js 24, pnpm, WebView2 on Windows, Xcode Command Line Tools on macOS, and the WebKitGTK packages from `.github/workflows/ci.yml` on Linux.

```sh
pnpm -C app install
pnpm -C app-orca install
pnpm -C app dev
```

| Task | Command |
|---|---|
| Full verification | `scripts/verify.cmd` (Windows), `scripts/verify.sh` (macOS/Linux) |
| Live e2e (Windows only: needs WebView2 CDP) | `pnpm -C app e2e` |
| Installers | see [docs/build.md](docs/build.md) |

Layout: `crates/` holds the Rust core, CLI and protocol; `app/` is the Tauri shell; `app-orca/` is the React UI.
Plan and status: [docs/plan/PLAN.md](docs/plan/PLAN.md), [docs/plan/PROGRESS.md](docs/plan/PROGRESS.md).
Contributing: [.github/CONTRIBUTING.md](.github/CONTRIBUTING.md).

## License

[MIT](LICENSE). The React UI in `app-orca/` is adapted from [Orca](https://github.com/stablyai/orca) (MIT). See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
