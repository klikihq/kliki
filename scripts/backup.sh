#!/bin/sh
# Backs up a Docker installation: database, uploaded files and sign-in secret, in one file.
# Usage: scripts/backup.sh [file]     (default: backups/<date>.tar)
# The app is paused while this runs, usually for a few seconds, so everything matches.
# Keep the file private: it holds everything, including what opens saved keys.
set -eu
umask 077
case "${1:-}" in
  -*) sed -n '2,5s/^# //p' "$0"; exit 2 ;;
  '' ) file="" ;;
  /*) file="$1" ;;
  *) file="$PWD/$1" ;;
esac
cd "$(dirname "$0")/.."
[ -n "$file" ] || file="$PWD/backups/$(date -u +%Y-%m-%d-%H%M%S).tar"
[ ! -e "$file" ] || { echo "$file already exists." >&2; exit 1; }
mkdir -p "$(dirname "$file")"

paused=""
finish() {
  code=$?
  trap - EXIT
  [ -z "$paused" ] || docker compose --progress quiet unpause web || echo "Run: docker compose unpause web" >&2
  rm -f "$file.part"
  exit $code
}
trap finish EXIT
trap 'exit 130' INT TERM

docker compose --progress quiet up --detach --wait db
if [ -n "$(docker compose ps --status running --quiet web)" ]; then
  paused=1
  docker compose --progress quiet pause web
fi
docker compose --progress quiet run --rm --no-TTY tools backup > "$file.part"
mv "$file.part" "$file"
echo "Saved $file ($(du -h "$file" | cut -f1))"
