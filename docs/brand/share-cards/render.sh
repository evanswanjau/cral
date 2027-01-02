#!/usr/bin/env bash
# Renders join-drivers.html to the merchant app's og:image (1200x630 JPEG). Run from Git Bash in this folder.
# Needs Chrome and ffmpeg. Keep the JPEG under 300 KB: WhatsApp drops heavier preview images.
set -e
CHROME="${CHROME:-/c/Program Files/Google/Chrome/Application/chrome.exe}"
DIR="$(pwd -W 2>/dev/null || pwd)"
TMP="$(mktemp -d)"; TMPW="$(cd "$TMP" && (pwd -W 2>/dev/null || pwd))"
"$CHROME" --headless=new --disable-gpu --hide-scrollbars --force-device-scale-factor=1 --allow-file-access-from-files \
  --user-data-dir="$TMPW/p" --window-size=1200,630 --virtual-time-budget=8000 \
  --screenshot="$TMPW/card.png" "file:///${DIR// /%20}/join-drivers.html" >/dev/null 2>&1
ffmpeg -y -loglevel error -i "$TMPW/card.png" -q:v 3 "$DIR/../../../apps/merchant/public/images/share/join-drivers.jpg"
rm -rf "$TMP"
