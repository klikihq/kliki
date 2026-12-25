#!/bin/sh
# Proves that a backup really brings everything back: backs up, DELETES this
# installation with all its data, starts an empty one, restores and compares.
# For test installations only, such as in CI.
set -eu
cd "$(dirname "$0")/.."
[ "${KLIKI_TEST_INSTALLATION:-}" = delete-everything ] || {
  echo "This deletes all data. For a test installation, set KLIKI_TEST_INSTALLATION=delete-everything." >&2
  exit 1
}
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

# Every row of every table, every file and the sign-in secret, as checksums.
# Left out: rate limits, which change by themselves, the app's own job queue, and the
# mark that the clean-up job puts on unused files every 15 minutes.
fingerprint() {
  docker compose exec -T db psql -X -U demos -d demos -v ON_ERROR_STOP=1 -At <<'SQL'
SELECT format(
  $$SELECT 'table %s', count(*), md5(coalesce(string_agg(r, '|' ORDER BY r), ''))
    FROM (SELECT (to_jsonb(t) - 'unreferencedSince')::text AS r FROM %I t) x$$,
  tablename, tablename)
FROM pg_tables WHERE schemaname = 'public' AND tablename <> 'RateLimit' ORDER BY tablename
\gexec
SQL
  docker compose exec -T web sh -c '
    cd /data/files && find . -type f -exec sha256sum {} + | sort -k2 | sed "s/^/file /"
    echo "secret $(sha256sum < /secrets/auth_secret)"'
}

fingerprint > "$work/before"
grep -q '^table Demo|[1-9]' "$work/before" || { echo "Nothing to test with: make a demo first." >&2; exit 1; }
scripts/backup.sh "$work/backup.tar"

echo "A cut-off backup must be refused, and change nothing."
head -c "$(($(wc -c < "$work/backup.tar") * 2 / 3))" "$work/backup.tar" > "$work/cut.tar"
if scripts/restore.sh "$work/cut.tar" --yes; then echo "It was accepted!" >&2; exit 1; fi
fingerprint > "$work/after-cut"
diff "$work/before" "$work/after-cut"

docker compose down --volumes
docker compose up --detach --wait --wait-timeout 180
scripts/restore.sh "$work/backup.tar" --check
fingerprint > "$work/empty"
if diff -q "$work/before" "$work/empty" > /dev/null; then echo "The new installation isn't empty." >&2; exit 1; fi

scripts/restore.sh "$work/backup.tar" --yes
fingerprint > "$work/after"
diff "$work/before" "$work/after"
echo "Restored completely: $(grep -c '^table ' "$work/after") tables, $(grep -c '^file ' "$work/after") files, and the sign-in secret."
