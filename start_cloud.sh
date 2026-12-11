#!/usr/bin/env bash
# One-shot setup + start for a Linux cloud machine (e.g. Instabox).
set -e
cd "$(dirname "$0")"

if ! command -v google-chrome >/dev/null; then
  sudo apt-get update
  sudo apt-get install -y wget xvfb x11vnc fluxbox
  wget -q https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb
  sudo apt-get install -y ./google-chrome-stable_current_amd64.deb
  rm -f google-chrome-stable_current_amd64.deb
fi

npm ci

export DISPLAY=:99
Xvfb :99 -screen 0 1280x800x24 &
sleep 2
fluxbox >/dev/null 2>&1 &
# VNC so you can scan the WhatsApp QR / log in to Gmail once. Protect with a password:
#   x11vnc -storepasswd   (run once), then it is used below.
x11vnc -display :99 -forever -usepw -rfbport 5900 -bg >/dev/null 2>&1 || \
  echo "VNC not started: run 'x11vnc -storepasswd' first, then re-run."

PORT=8787 npm start
