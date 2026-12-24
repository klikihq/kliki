#!/usr/bin/env bash
# Runs the desktop recorder's tests on a screen of their own (Linux, needs Xvfb, openbox and xdotool).
set -euo pipefail
cd "$(dirname "$0")/.."
xvfb-run --auto-servernum --server-args='-screen 0 1400x900x24' bash -c '
  openbox & wm=$!
  sleep 1
  status=0
  pnpm exec playwright test "$@" || status=$?
  kill "$wm" 2>/dev/null || true
  exit "$status"
' -- "$@"
