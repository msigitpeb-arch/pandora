# Security policy

## Reporting a vulnerability

Please report security issues privately through GitHub: **Security → Report a vulnerability** on this repository. Do not open a public issue.

Include the affected version, your platform, steps to reproduce, and what an attacker could do.

## Scope

Of particular interest:

- Any path where Pandora reads, stores or sends provider credentials (tokens, cookies, API keys, credential files).
- Any network call from Pandora to a provider API.
- File access outside registered projects and worktrees.
- Another user or process on the same machine connecting to the Pandora core.
- Agent permission prompts being answered or bypassed without the user.

Supported version: the latest release.
