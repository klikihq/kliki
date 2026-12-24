#!/bin/sh
# Puts a backup back. REPLACES all demos, files, accounts and settings of this Kliki.
# Usage: ./restore.sh <file> [--yes]     or, to only check a backup:
#        ./restore.sh <file> --check
# Backups made with scripts/backup.sh in a copy of the source code work too.
set -eu
umask 077
[ -n "${1:-}" ] && [ -f "$1" ] || { sed -n '2,5s/^# //p' "$0" >&2; exit 2; }
case "$1" in /*) file="$1" ;; *) file="$PWD/$1" ;; esac
cd "$(dirname "$0")"
[ -f .env ] || { echo "$PWD/.env is missing. Run the installer first." >&2; exit 1; }
# Docker prefers settings of this shell to those in .env. Only .env should count.
# shellcheck disable=SC2016
for name in $(grep -o '\${[A-Z0-9_]*' docker-compose.yml | tr -d '${') \
  COMPOSE_PROJECT_NAME COMPOSE_FILE COMPOSE_PROFILES COMPOSE_ENV_FILES; do
  unset "$name"
done

case "${2:-}" in
  --check | --yes) ;;
  '')
    printf 'This replaces all demos, files, accounts and settings of this Kliki with the backup.\nType "replace" to go on: '
    read -r answer
    [ "$answer" = replace ] || { echo "Nothing was changed."; exit 1; }
    ;;
  *) echo "Unknown option: $2" >&2; exit 2 ;;
esac

DATA_SH="$(docker compose --progress quiet run --rm --no-deps --no-TTY --entrypoint cat web /app/docker/data.sh < /dev/null)"
MIGRATION_NAMES="$(docker compose --progress quiet run --rm --no-deps --no-TTY --entrypoint ls web /app/migrations < /dev/null)"
export DATA_SH MIGRATION_NAMES
tools() { docker compose --progress quiet run --rm --no-TTY -e DATA_SH -e MIGRATION_NAMES tools "$@" < "$file"; }

docker compose --progress quiet up --detach --wait --no-recreate db
if [ "${2:-}" = --check ]; then
  tools restore --check
  exit
fi

# The settings of the backup, but with what belongs to this computer and its database.
own='POSTGRES_PASSWORD|KLIKI_PORT|APP_URL|COMPOSE_PROJECT_NAME'
secret="$(tar -xOf "$file" auth_secret 2>/dev/null)" && [ -n "$secret" ] ||
  { echo "This isn't a complete backup file. Nothing was changed." >&2; exit 1; }
trap 'rm -f .env.new .env.backup' EXIT
trap 'exit 130' INT TERM
tar -xOf "$file" env > .env.backup 2>/dev/null || cp .env .env.backup
{
  grep -Ev "^($own|AUTH_SECRET)=" .env.backup || true
  grep -E "^($own)=" .env
  echo "AUTH_SECRET=$secret"
} > .env.new

docker compose --progress quiet stop web
# On failure the app starts again with what was there before.
trap 'rm -f .env.new .env.backup; docker compose --progress quiet up --detach --wait' EXIT
tools restore
cp .env .env.before-restore
mv .env.new .env
echo "The settings from before are in $PWD/.env.before-restore."
