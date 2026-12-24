#!/bin/sh
# Backs up Kliki: database, uploaded files and .env, in one file.
# Usage: ./backup.sh [file]     (default: backups/<date>.tar in Kliki's folder)
# The app is paused while this runs, usually for a few seconds, so everything matches.
# Keep the file private: it holds everything, including your secrets.
set -eu
umask 077
case "${1:-}" in
  -*) sed -n '2,5s/^# //p' "$0"; exit 2 ;;
  '') file="" ;;
  /*) file="$1" ;;
  *) file="$PWD/$1" ;;
esac
cd "$(dirname "$0")"
[ -f .env ] || { echo "$PWD/.env is missing. Nothing was backed up." >&2; exit 1; }
[ -n "$file" ] || file="$PWD/backups/$(date -u +%Y-%m-%d-%H%M%S).tar"
[ ! -e "$file" ] || { echo "$file already exists." >&2; exit 1; }
mkdir -p "$(dirname "$file")"
# Docker prefers settings of this shell to those in .env. Only .env should count.
# shellcheck disable=SC2016
for name in $(grep -o '\${[A-Z0-9_]*' docker-compose.yml | tr -d '${') \
  COMPOSE_PROJECT_NAME COMPOSE_FILE COMPOSE_PROFILES COMPOSE_ENV_FILES; do
  unset "$name"
done

paused=""
finish() {
  code=$?
  trap - EXIT
  [ -z "$paused" ] || docker compose --progress quiet unpause web || echo "Run in $PWD: docker compose unpause web" >&2
  rm -f "$file.part"
  exit $code
}
trap finish EXIT
trap 'exit 130' INT TERM

DATA_SH="$(docker compose --progress quiet run --rm --no-deps --no-TTY --entrypoint cat web /app/docker/data.sh < /dev/null)"
SETTINGS="$(cat .env)"
export DATA_SH SETTINGS
docker compose --progress quiet up --detach --wait --no-recreate db
if [ -n "$(docker compose ps --status running --quiet web)" ]; then
  paused=1
  docker compose --progress quiet pause web
fi
docker compose --progress quiet run --rm --no-TTY -e DATA_SH -e SETTINGS tools backup < /dev/null > "$file.part"
mv "$file.part" "$file"
echo "Saved $file ($(du -h "$file" | cut -f1))"
