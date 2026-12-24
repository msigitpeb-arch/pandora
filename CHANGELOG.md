# Changelog

Release notes for Pandora.

## [1.0.0-rc.1](https://github.com/msigitpeb-arch/pandora/releases/tag/v1.0.0-rc.1) (2026-12-24)

- Removed or updated links and settings that belonged to Orca (theme plugins, telemetry switch and policy, Windows administrator mode, secrets docs, terminal issue link).
- Added Getting started and Updates and problems sections to `README.md`, and added this changelog.
- Corrected workspace package license metadata in `Cargo.toml` to MIT.

Known gaps:

- The macOS build has not been tested by hand.
- Updating from inside the app has not been tested end to end.
- "The workspace list hit an error" can still appear in the sidebar on Linux, cause unknown.
- Gemini CLI has not been tested against the real CLI.

## [1.0.0-beta.5](https://github.com/msigitpeb-arch/pandora/releases/tag/v1.0.0-beta.5) (2026-12-24)

- Added "Copy error details" and "Report issue" actions for error reports.
- Startup failures now show an error screen.
- Added a local interface error log.
- Added signed in-app updates.
- Added first-run help with official CLI sign-in commands.
- Applied security review changes: credential files blocked as chat attachments, stricter sub-agent auto-allow, and logs hide secrets.
- Added one-click build launchers.

## [1.0.0-beta.4](https://github.com/msigitpeb-arch/pandora/releases/tag/v1.0.0-beta.4) (2026-12-20)

- Enabled chat for Claude and Codex by default through the official CLIs.
- Added opt-in "Sub-agents run without asking", off by default.
- Fixed a sidebar crash in orchestrator mode.
- Added guided tips for new installs.

## [1.0.0-beta.3](https://github.com/msigitpeb-arch/pandora/releases/tag/v1.0.0-beta.3) (2026-12-18)

- Added orchestrator mode, off by default, with 3 sub-agents at once by default.
- Added the `pandora` CLI on every agent's `PATH`.
- Added switching agent or model mid-chat with context kept.
- Stop button interrupts and then ends the agent process after 5 seconds.
- Added attaching files and pasting images.
- Fixed model sync issues and updated the app icon.

## [1.0.0-beta.2](https://github.com/msigitpeb-arch/pandora/releases/tag/v1.0.0-beta.2) (2026-12-17)

- Added plain folders as projects.
- Agents start in the login shell on macOS and Linux (thanks @gilanggsb).
- Core is replaced after an app update and stopped when the app closes.
- Synced model lists from the official CLIs.
- Added desktop app status per agent in Settings > Agents.

## [1.0.0-beta.1](https://github.com/msigitpeb-arch/pandora/releases/tag/v1.0.0-beta.1) (2026-12-16)

- First public beta.
