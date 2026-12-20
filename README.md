<p align="center">
  <img src="docs/assets/pandora-icon.png" alt="Pandora" width="128" />
</p>

<h1 align="center">Pandora</h1>

<p align="center">
  Run Claude Code, Antigravity, OpenCode, Codex, and Gemini CLI side by side, on your own subscriptions.
</p>

<p align="center">
  <a href="https://github.com/msigitpeb-arch/pandora/actions/workflows/ci.yml"><img src="https://github.com/msigitpeb-arch/pandora/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI" /></a>
  <a href="https://github.com/msigitpeb-arch/pandora/releases"><img src="https://img.shields.io/github/v/release/msigitpeb-arch/pandora?include_prereleases&style=flat" alt="Latest release" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue?style=flat" alt="License: MIT" /></a>
  <img src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-lightgrey?style=flat" alt="Platforms: Windows, macOS, Linux" />
  <a href="https://github.com/msigitpeb-arch/pandora/stargazers"><img src="https://img.shields.io/github/stars/msigitpeb-arch/pandora?style=flat" alt="GitHub stars" /></a>
</p>

<p align="center">
  <a href="#download">Download</a> ·
  <a href="https://github.com/msigitpeb-arch/pandora/releases">Releases</a> ·
  <a href="#contributing">Contributing</a> ·
  <a href="#license">License</a>
</p>

## What it is

Pandora is a desktop app for running multiple coding agents side by side using the official CLIs you already signed in to. A Tauri v2 shell and React UI connect to a background Rust daemon (`pandora-core`) that manages PTY terminals, git worktrees, and local state. Closing or restarting the window keeps sessions alive in the core so you can resume where you left off.

## Features

- **Chat or terminal per agent**: Use structured chat (ACP for Antigravity and OpenCode; opt-in `stream-json` for Claude Code) or full interactive PTY terminals.
- **Workspace and worktree isolation**: Give each task its own git worktree, or create multiple isolated workspaces inside a plain folder project.
- **Switch agent or model mid-chat**: Change the active agent or model during a conversation while preserving context and recording a handoff marker.
- **Optional orchestrator mode**: Enable an orchestrator workspace that dispatches work to child sub-agent chats (3 at once by default, configurable in Settings) and wakes on replies.
- **Model picker and CLI sync**: Select models and reasoning effort per agent family, synced directly from your installed CLIs.
- **Attachments, file tree, and Git panel**: Attach files or images in chat, browse and edit files, and review diffs or commit changes per worktree.
- **Scriptable `pandora` CLI**: Manage projects, workspaces, and agent sessions from your own shell via `pandora-cli`.

## Supported agents

| Agent | Binary | Terminal | Chat | Notes |
|---|---|---|---|---|
| Claude Code | `claude` | Yes | Opt-in (`stream-json`) | Chat mode requires opt-in risk notice |
| Antigravity | `agy` | Yes | Yes (ACP) | Verified against CLI |
| OpenCode | `opencode` | Yes | Yes (ACP) | Verified against CLI |
| Codex | `codex` | Yes | No | Status rules checked against codex-cli 0.179 |
| Gemini CLI | `gemini` | Yes | No | Status rules from docs; not yet tested against live CLI |

## Your accounts stay yours

Pandora is a local launcher, not a proxy or provider client.

- **Official CLIs only**: Sign in through each provider's official CLI. Pandora has no login screen and no OAuth flow.
- **No credential access**: Pandora never reads, stores, copies, or sends tokens, cookies, API keys, or credential files.
- **No hidden API calls**: Pandora never calls provider APIs, including for usage or quota polling, and has no account switching.
- **Safe permission defaults**: Bypass flags (`--dangerously-skip-permissions`, `--yolo`, etc.) are off by default unless you enable them per agent.
- **No telemetry**: Nothing is sent out. See [AGENTS.md](AGENTS.md) and [Security policy](.github/SECURITY.md).

## Download

Download the latest build from [Releases](https://github.com/msigitpeb-arch/pandora/releases). Install and sign in to each agent CLI yourself first.

| OS | File | Notes |
|---|---|---|
| Windows (x64) | `Pandora_<version>_x64-setup.exe` (`pandora-windows-x64`) | Unsigned NSIS installer. If SmartScreen appears, choose **More info** -> **Run anyway**. |
| macOS (Apple Silicon, Intel) | `.dmg` (`pandora-macos-arm64`, `pandora-macos-x64`) | Unsigned. Right-click `Pandora.app` -> **Open** on first launch, or run `xattr -dr com.apple.quarantine /Applications/Pandora.app`. |
| Linux (x64) | `.deb` / `.AppImage` (`pandora-linux-x64`) | Unsigned. Run `chmod +x Pandora_*.AppImage` before executing the AppImage. |

## Build from source

Requirements: Rust stable (`rustfmt`, `clippy`), Node.js 24, pnpm 12, WebView2 on Windows, Xcode Command Line Tools on macOS, or the WebKitGTK packages listed in [ci.yml](.github/workflows/ci.yml) on Linux.

```sh
pnpm -C app install --frozen-lockfile
pnpm -C app-pandora install --frozen-lockfile
pnpm -C app dev
```

To build release installers locally:

```sh
pnpm -C app bundle
```

Or double-click the launcher for your OS in the repo root: `build-windows.cmd`, `build-macos.command`, or `build-linux.sh`. Each one checks the toolchain, offers to install what is missing, builds, and puts the installers in `dist/windows/`, `dist/macos/`, or `dist/linux/`. Clone the repo with git first; a ZIP download does not build.

See [docs/build.md](docs/build.md) for platform-specific packaging details, including building Linux bundles via Docker on Windows.

## Contributing

Read [AGENTS.md](AGENTS.md) and [.github/CONTRIBUTING.md](.github/CONTRIBUTING.md) before opening a pull request. Branch from `main`, keep changes minimal, and run `scripts/verify.cmd` (Windows) or the checks in [ci.yml](.github/workflows/ci.yml) before pushing.

## License

MIT. Includes third-party code under the MIT license; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
