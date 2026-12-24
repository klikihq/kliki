#!/bin/sh
# Puts a backup made by scripts/backup.sh back. REPLACES everything on this server.
# Usage: scripts/restore.sh <file> [--yes]     or, to only check a backup:
#        scripts/restore.sh <file> --check
set -eu
[ -n "${1:-}" ] && [ -f "$1" ] || { sed -n '2,4s/^# //p' "$0" >&2; exit 2; }
case "$1" in /*) file="$1" ;; *) file="$PWD/$1" ;; esac
cd "$(dirname "$0")/.."

case "${2:-}" in
  --check)
    docker compose --progress quiet up --detach --wait db
    exec docker compose --progress quiet run --rm --no-TTY tools restore --check < "$file"
    ;;
  --yes) ;;
  '')
    printf 'This replaces all demos, files and accounts on this server with the backup.\nType "replace" to go on: '
    read -r answer
    [ "$answer" = replace ] || { echo "Nothing was changed."; exit 1; }
    ;;
  *) echo "Unknown option: $2" >&2; exit 2 ;;
esac

docker compose --progress quiet up --detach --wait db
docker compose --progress quiet stop web
# On failure the app starts again with what was there before.
trap 'docker compose --progress quiet up --detach --wait web' EXIT
docker compose --progress quiet run --rm --no-TTY tools restore < "$file"
