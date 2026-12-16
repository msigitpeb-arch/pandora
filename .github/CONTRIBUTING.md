# Contributing

1. Read [AGENTS.md](../AGENTS.md). Its account-safety rules apply to every change.
2. Branch from `main`, keep the change focused, and open a pull request to `main`.
3. Run `scripts/verify.cmd` (or the same steps from `.github/workflows/ci.yml`) before pushing. CI must pass on Windows, macOS and Linux.

Code rules:

- Only what the change needs. No speculative features or abstractions.
- Files around 300 lines and functions around 30 lines; hard limits 400 and 50.
- Entry files only wire things together.
- No banner, emoji or narrating comments.
- No secrets in the repo.

Code taken from Orca keeps its MIT notice and is listed in `THIRD_PARTY_NOTICES.md`. Do not copy code from herdr.
