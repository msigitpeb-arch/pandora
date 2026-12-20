#!/usr/bin/env bash
# Double-click in Finder to build the Pandora .dmg on this Mac.
cd "$(dirname "$0")" || exit 1
bash scripts/build-unix.sh
status=$?
[ "$status" -eq 0 ] && open dist/macos
read -r -p "Press Enter to close..." _
exit "$status"
