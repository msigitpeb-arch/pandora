#!/usr/bin/env bash
# Double-click (Run) or start from a terminal to build the Pandora .deb and .AppImage.
cd "$(dirname "$0")" || exit 1
if [ ! -t 0 ]; then
  for term in x-terminal-emulator gnome-terminal konsole xfce4-terminal xterm; do
    command -v "$term" >/dev/null 2>&1 || continue
    [ "$term" = gnome-terminal ] && exec "$term" -- bash "$0"
    exec "$term" -e bash "$0"
  done
fi
bash scripts/build-unix.sh
status=$?
[ "$status" -eq 0 ] && command -v xdg-open >/dev/null 2>&1 && xdg-open dist/linux >/dev/null 2>&1 &
read -r -p "Press Enter to close..." _
exit "$status"
