#!/usr/bin/env bash
# Tries install.sh the way people use it: install, fill, update, recreate, back up,
# delete, restore, and everything that can go wrong. Uses its own folder, port, project
# and volumes, and removes only those. Needs the images of docker/release/docker-compose.yml
# on this computer, and Playwright's browser:
#   scripts/test-install.sh
#   TEST_BASH="/path/to/bash" scripts/test-install.sh     with another bash
set -euo pipefail
cd "$(dirname "$0")/.."
repo="$PWD"
port="${TEST_PORT:-3290}"
files_port=$((port + 1))
sample_port=$((port + 2))
project="kliki-install-test-$port"
work="$(mktemp -d)"
dir="$work/my kliki"
read -r -a shell <<< "${TEST_BASH:-bash}"
export KLIKI_BASE_URL="http://127.0.0.1:$files_port"
# Docker prefers settings of this shell to those in .env, such as the ones CI sets.
# shellcheck disable=SC2016,SC2046
unset $(grep -o '\${[A-Z0-9_]*' docker/release/docker-compose.yml | tr -d '${') COMPOSE_PROJECT_NAME COMPOSE_FILE COMPOSE_PROFILES

# The project below is only ever this test's own.
if [ -n "$(docker volume ls -q --filter "name=^${project}_")" ]; then
  echo "Left over from an earlier test: docker compose -p $project down --volumes" >&2
  exit 1
fi
mkdir "$work/www" "$work/bin"
cp docker/release/install.sh docker/release/docker-compose.yml "$work/www"
python3 -m http.server --bind 127.0.0.1 --directory "$work/www" "$files_port" > /dev/null 2>&1 &
server=$!
finish() {
  code=$?
  trap - EXIT
  if [ $code != 0 ] && [ -f "$dir/docker-compose.yml" ]; then
    (cd "$dir" && docker compose logs --no-color | tail -60) || true
  fi
  kill "$server" 2>/dev/null || true
  cd "$work"
  docker compose -p "$project" --profile '*' down --volumes > /dev/null 2>&1 || true
  # The app's user owns nothing here, so this needs no special rights.
  rm -rf "$work"
  exit $code
}
trap finish EXIT
for _ in 1 2 3 4 5 6 7 8 9 10; do curl -fs "$KLIKI_BASE_URL/install.sh" > /dev/null && break; sleep 0.5; done

title() { printf '\n== %s\n' "$*"; }
die() { echo "FAILED: $*" >&2; exit 1; }
# As in the README. Settings of the shell must not matter.
install() {
  curl -fsSL "http://127.0.0.1:$files_port/install.sh" |
    env KLIKI_DIR="$dir" COMPOSE_PROJECT_NAME="$project" KLIKI_PORT="$port" \
      APP_URL=http://wrong.example AUTH_SECRET=wrong POSTGRES_PASSWORD=wrong "$@" "${shell[@]}"
}
# must_fail <words of the message> [settings]
must_fail() {
  words="$1"; shift
  if install "$@" > "$work/out" 2>&1; then cat "$work/out"; die "it should have stopped: $words"; fi
  grep -q "$words" "$work/out" || { cat "$work/out"; die "no clear message: $words"; }
  echo "ok: $(grep 'was not installed' "$work/out")"
}
in_dir() { (cd "$dir" && "$@"); }
fingerprint() {
  in_dir docker compose exec -T db psql -X -U demos -d demos -v ON_ERROR_STOP=1 -At <<'SQL'
SELECT format(
  $$SELECT 'table %s', count(*), md5(coalesce(string_agg(t::text, '|' ORDER BY t::text), '')) FROM %I t$$,
  tablename, tablename)
FROM pg_tables WHERE schemaname = 'public' AND tablename <> 'RateLimit' ORDER BY tablename
\gexec
SQL
  in_dir docker compose exec -T web sh -c 'cd /data/files && find . -type f -exec sha256sum {} + | sort -k2 | sed "s/^/file /"'
  sed 's/^/env /' "$dir/.env"
}
same() { fingerprint > "$work/now"; diff "$work/before" "$work/now" > "$work/diff" || die "$1: $(cut -d'|' -f1,2 "$work/diff" | sed 's/=.*/=(hidden)/')"; echo "ok: $1"; }

title "Things that go wrong before anything is installed"
mkdir "$work/empty"
for tool in bash uname sed tr tail od curl grep rm; do ln -s "$(command -v $tool)" "$work/bin/$tool"; done
must_fail 'Docker is missing' PATH="$work/bin"
# shellcheck disable=SC2016
printf '#!/bin/sh\n[ "$1" = compose ]\n' > "$work/bin/docker"
chmod +x "$work/bin/docker"
must_fail 'Docker is not running' PATH="$work/bin:$PATH"
[ ! -e "$dir" ] || die "a folder was left behind"
must_fail 'could not be downloaded' KLIKI_BASE_URL="http://127.0.0.1:$files_port/nothing"
must_fail 'could not be downloaded' KLIKI_BASE_URL=http://127.0.0.1:9
must_fail "port $files_port is already in use" KLIKI_PORT="$files_port"
must_fail 'must be a number' KLIKI_PORT=80a
must_fail "copy of Kliki's source" KLIKI_DIR="$repo"
[ -z "$(ls -A "$dir")" ] || die "files were left behind"
[ -z "$(docker volume ls -q --filter "name=^${project}_")" ] || die "volumes were left behind"
echo "ok: nothing was left behind"

title "Install"
install | tee "$work/out"
grep -q "Kliki is ready: http://localhost:$port" "$work/out" || die "no address shown"
for name in POSTGRES_PASSWORD AUTH_SECRET; do
  secret="$(sed -n "s/^$name=//p" "$dir/.env")"
  [ ${#secret} = 64 ] || die "a secret is too short"
  if grep -q "$secret" "$work/out"; then die "a secret was shown"; fi
done
[ "$(find "$dir/.env" -perm 600)" ] || die ".env is not private"
[ "$(in_dir docker compose port web 3000)" = "127.0.0.1:$port" ] || die "it listens elsewhere"
echo "ok: private .env, no secrets shown, 127.0.0.1 only"

title "Create the administrator, upload pictures and make a demo"
E2E_BASE_URL="http://localhost:$port" pnpm --filter @kliki/e2e exec playwright test --no-deps setup demos.spec.ts \
  -g 'a fresh server|builds a five-step demo'
fingerprint > "$work/before"
grep -q '^table User|1|' "$work/before" || die "no administrator"
grep -q '^file ' "$work/before" || die "no pictures"

title "Run the installer again, with a download that breaks off once"
mkdir "$work/shaky"
cat > "$work/shaky/docker" <<EOF
#!/bin/sh
case " \$* " in *" pull "*) [ -e "$work/broke" ] || { : > "$work/broke"; echo "connection reset" >&2; exit 1; } ;; esac
exec "$(command -v docker)" "\$@"
EOF
chmod +x "$work/shaky/docker"
install KLIKI_PORT=3999 PATH="$work/shaky:$PATH" | tee "$work/out"
grep -q 'Trying again' "$work/out" || die "the download wasn't tried again"
grep -q "stays on port $port" "$work/out" || die "nothing said about the port"
same "account, pictures and .env are unchanged after an update"

title "An update that fails leaves the version that runs"
sed 's/^\( *image: .*\/web:\).*/\1no-such-version/' docker/release/docker-compose.yml > "$work/www/docker-compose.yml"
must_fail 'images could not be downloaded'
cp docker/release/docker-compose.yml "$work/www/docker-compose.yml"
cmp "$dir/docker-compose.yml" docker/release/docker-compose.yml || die "the setup file was replaced"
same "still running, unchanged"

title "Recreate the containers"
in_dir docker compose down
in_dir docker compose up --detach --wait
same "everything is still there"

title "Data without .env"
mv "$dir/.env" "$work/env"
must_fail '.env is missing'
[ ! -e "$dir/.env" ] || die "a new .env was made"
mv "$work/env" "$dir/.env"

title "Back up, delete, install again, restore and compare"
echo 'SMTP_FROM=Test <test@example.com>' >> "$dir/.env"
"$dir/backup.sh" "$work/backup.tar"
[ "$(find "$work/backup.tar" -perm 600)" ] || die "the backup is not private"
fingerprint > "$work/before"
in_dir docker compose down --volumes
rm -r "$dir"
install > /dev/null
fingerprint > "$work/now"
if diff -q "$work/before" "$work/now" > /dev/null; then die "the new installation isn't empty"; fi
head -c "$(($(wc -c < "$work/backup.tar") * 2 / 3))" "$work/backup.tar" > "$work/cut.tar"
cp "$work/now" "$work/new"
if "$dir/restore.sh" "$work/cut.tar" --yes; then die "a cut-off backup was accepted"; fi
fingerprint > "$work/now"; diff "$work/new" "$work/now" > /dev/null || die "a cut-off backup changed something"
"$dir/restore.sh" "$work/backup.tar" --check
fingerprint > "$work/now"; diff "$work/new" "$work/now" > /dev/null || die "a check changed something"
"$dir/restore.sh" "$work/backup.tar" --yes
# The database password belongs to the new database, and the order of .env may differ.
for part in before now; do
  [ $part = before ] || fingerprint > "$work/now"
  grep -v '^env' "$work/$part" > "$work/$part.data"
  grep '^env [A-Z]' "$work/$part" | grep -v POSTGRES_PASSWORD | sort > "$work/$part.env"
done
diff "$work/before.data" "$work/now.data" > /dev/null || die "the restored data differs"
diff "$work/before.env" "$work/now.env" > /dev/null || die "the restored settings differ"
install > /dev/null
echo "ok: $(grep -c '^table ' "$work/now") tables, $(grep -c '^file ' "$work/now") files and the settings are back"

title "Record with AI"
echo COMPOSE_PROFILES=recording >> "$dir/.env"
# The sample product and the stand-in AI, next to the app.
sed "s#\./apps#$repo/apps#; s#127.0.0.1:4310#127.0.0.1:$sample_port#" compose.recording-test.yaml > "$dir/docker-compose.override.yml"
install > /dev/null
in_dir docker compose up --detach --wait --wait-timeout 180
in_dir docker compose exec -T browser node -e '
  const reach = (url) => fetch(url, { signal: AbortSignal.timeout(4000) }).then(() => true, () => false);
  const port = (host, port) => new Promise((done) => {
    const s = require("net").connect({ host, port, timeout: 4000 }, () => done(true));
    s.on("error", () => done(false)); s.on("timeout", () => done(false));
  });
  (async () => {
    const open = [];
    if (await reach("https://example.com")) open.push("internet by name");
    if (await port("1.1.1.1", 443)) open.push("internet by address");
    if (await port("db", 5432)) open.push("database");
    if (Object.keys(process.env).some((n) => /SECRET|PASSWORD|DATABASE/.test(n))) open.push("secrets");
    try { require("fs").writeFileSync("/opened", ""); open.push("writable disk"); } catch {}
    if (open.length) { console.error("The browser can reach: " + open.join(", ")); process.exit(1); }
    console.log("ok: no internet, database, secrets or writable disk");
  })();'
E2E_BASE_URL="http://localhost:$port" E2E_RECORDING_SAMPLE="http://127.0.0.1:$sample_port" \
  pnpm --filter @kliki/e2e exec playwright test prompt-recording --no-deps

title "All passed"
