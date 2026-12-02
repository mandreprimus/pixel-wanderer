#!/bin/bash
# Pixel Wanderer: set it up on this computer (Linux: a Raspberry Pi, Debian, Ubuntu, Fedora...), or repair it. Double-click
# it in the file manager ("Execute in Terminal"), or run: bash install.sh
# It puts in a menu entry (Games > Pixel Wanderer) and, where the system has systemd, its little web server as a user
# service that starts with you; nothing else. To remove it: bash install.sh --remove
# (Windows or a Mac: no install needed - run run.py with Python 3, or open the public page in a browser.)
set -eu
cd "$(dirname "$(readlink -f "$0")")"
HERE="$PWD"
APPS="$HOME/.local/share/applications" UNITS="$HOME/.config/systemd/user"
if [ "${1:-}" = "--remove" ]; then
    systemctl --user disable --now pixel-wanderer.service 2>/dev/null || true
    rm -f "$UNITS/pixel-wanderer.service" "$APPS/pixel-wanderer.desktop"
    echo "Pixel Wanderer's menu entry and server are removed (this folder is left as it is)."
    exit 0
fi
mkdir -p "$APPS"
chmod +x bin/pixel-wanderer bin/pw-server.py run.py
sed "s|@HERE@|$HERE|g" pixel-wanderer.desktop > "$APPS/pixel-wanderer.desktop"
if command -v systemctl >/dev/null && systemctl --user show-environment >/dev/null 2>&1; then
    mkdir -p "$UNITS"
    sed "s|@HERE@|$HERE|g" systemd/pixel-wanderer.service > "$UNITS/pixel-wanderer.service"
    systemctl --user daemon-reload
    systemctl --user enable --now pixel-wanderer.service
fi
command -v python3 >/dev/null || echo "Note: Pixel Wanderer needs python3 (sudo apt install python3)."
echo "Pixel Wanderer is set up: your menu > Games > Pixel Wanderer (or run: python3 run.py)."
[ -t 0 ] && read -r -p "Press Enter to close." _ || true
