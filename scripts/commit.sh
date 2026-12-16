#!/usr/bin/env bash
# Commit for agy: the message is read from .agy-commit-msg because agy allow rules match exact commands only.
set -euo pipefail
cd "$(dirname "$0")/.."
if [ ! -f .agy-commit-msg ]; then echo "commit: tulis pesan ke .agy-commit-msg dulu"; exit 1; fi
git add -A
git commit -q -F .agy-commit-msg
rm .agy-commit-msg
git log --oneline -1
