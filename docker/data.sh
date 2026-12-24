#!/bin/sh
# Runs inside the "tools" container of compose.yaml. Use scripts/backup.sh and
# scripts/restore.sh, which call this and stop the app at the right moments.
#
#   data.sh backup            writes the backup to standard output
#   data.sh restore           reads a backup from standard input
#   data.sh restore --check   only checks it; changes nothing
set -eu

FORMAT=1
FILES=/data/files
SECRETS=/secrets
MIGRATIONS=/migrations

PGPASSWORD="$(cat "$SECRETS/db_password")"
# Without the notices about things that don't exist yet.
export PGPASSWORD PGHOST=db PGUSER=demos PGOPTIONS='-c client_min_messages=warning'

say() { echo "$*" >&2; }
fail() { say "$*"; exit 1; }
sql() { psql -X -q -v ON_ERROR_STOP=1 -At "$@"; }

backup() {
  work="$(mktemp -d)"
  trap 'rm -rf "$work"' EXIT
  pg_dump --format=custom --no-owner --no-privileges --file="$work/db.dump" demos
  {
    echo "format=$FORMAT"
    echo "created=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
    echo "migration=$(sql -d demos -c 'SELECT max(migration_name) FROM "_prisma_migrations" WHERE finished_at IS NOT NULL')"
  } > "$work/info"
  cp "$SECRETS/auth_secret" "$work/auth_secret"
  mkdir -p "$FILES"
  ln -s "$FILES" "$work/files"
  (cd "$work" && find -L files -type f | wc -l) > "$work/end"
  # "end" comes last: without it, the backup was cut off.
  tar -C "$work" -chf - info db.dump auth_secret files end
}

restore() {
  # On the same volume as the files, so they can be swapped in at once.
  new=/data/.restore
  rm -rf "$new"
  mkdir -p "$new"
  trap 'rm -rf "$new"' EXIT
  tar -C "$new" -xf - || fail "This isn't a complete backup file. Nothing was changed."
  for part in info db.dump auth_secret files end; do
    [ -e "$new/$part" ] || fail "This isn't a complete backup file ($part is missing). Nothing was changed."
  done
  [ -s "$new/auth_secret" ] || fail "The backup has no sign-in secret. Nothing was changed."
  format="$(sed -n 's/^format=//p' "$new/info")"
  migration="$(sed -n 's/^migration=//p' "$new/info")"
  [ "$format" = "$FORMAT" ] || fail "This backup has format $format; this version reads $FORMAT. Nothing was changed."
  [ "$(find "$new/files" -type f | wc -l)" -eq "$(cat "$new/end")" ] ||
    fail "Files are missing from this backup. Nothing was changed."
  [ -d "$MIGRATIONS/$migration" ] ||
    fail "This backup was made by a newer version. Update first, then restore. Nothing was changed."

  say "Backup of $(sed -n 's/^created=//p' "$new/info"), $(($(cat "$new/end"))) files."
  # Into a new database first. The present one is untouched until this has worked.
  sql -d postgres -c 'DROP DATABASE IF EXISTS demos_restore WITH (FORCE)' -c 'CREATE DATABASE demos_restore'
  if ! pg_restore --exit-on-error --no-owner --no-privileges --dbname=demos_restore "$new/db.dump"; then
    sql -d postgres -c 'DROP DATABASE IF EXISTS demos_restore WITH (FORCE)'
    fail "The database in this backup can't be read. Nothing was changed."
  fi
  if [ "${1:-}" = --check ]; then
    sql -d postgres -c 'DROP DATABASE demos_restore WITH (FORCE)'
    say "The backup is complete and readable."
    return
  fi

  # The old data is kept beside the new until everything is in place.
  chown -R 1000:1000 "$new/files"
  sql -d postgres -c 'DROP DATABASE IF EXISTS demos_old WITH (FORCE)'
  # A database can't be renamed while something is connected to it.
  sql -d postgres -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = 'demos'" > /dev/null
  sql -d postgres -c 'BEGIN; ALTER DATABASE demos RENAME TO demos_old; ALTER DATABASE demos_restore RENAME TO demos; COMMIT'
  if ! {
    mkdir -p "$FILES" && mv "$FILES" "$new/old-files" && mv "$new/files" "$FILES" &&
      cp "$new/auth_secret" "$SECRETS/.auth_secret" &&
      chown 1000:1000 "$SECRETS/.auth_secret" && chmod 0400 "$SECRETS/.auth_secret" &&
      mv -f "$SECRETS/.auth_secret" "$SECRETS/auth_secret"
  }; then
    [ ! -d "$new/old-files" ] || { rm -rf "$FILES"; mv "$new/old-files" "$FILES"; }
    sql -d postgres -c 'BEGIN; ALTER DATABASE demos RENAME TO demos_restore; ALTER DATABASE demos_old RENAME TO demos; COMMIT'
    fail "The files couldn't be put in place. The old data is back."
  fi
  sql -d postgres -c 'DROP DATABASE demos_old WITH (FORCE)'
  say "Restored."
}

case "${1:-}" in
  backup) backup ;;
  restore) restore "${2:-}" ;;
  *) fail "Usage: data.sh backup | restore [--check]" ;;
esac
