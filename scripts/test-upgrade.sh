#!/usr/bin/env bash
# Makes a demo in an old release, updates it to an image of the current code, and checks that
# the account, the demo, its pictures, its link and its downloaded file all still work.
# Uses its own network, containers and volumes, and removes only those. Needs Playwright's browser:
#   docker build --file docker/web.Dockerfile --tag kliki-web:new .
#   scripts/test-upgrade.sh kliki-web:new 0.1.0 0.2.0
set -euo pipefail
cd "$(dirname "$0")/.."
new="$1"; shift
[ $# -gt 0 ] || { echo "Usage: scripts/test-upgrade.sh <image> <old version>..." >&2; exit 1; }
port="${TEST_PORT:-3390}"
name="kliki-upgrade-test-$port"
if [ -n "$(docker ps -aq --filter "name=^$name-")" ]; then
  echo "Left over from an earlier test: containers called $name-..." >&2
  exit 1
fi

clean() {
  docker rm --force --volumes "$name-web" "$name-db" > /dev/null 2>&1 || true
  docker volume rm "$name-files" > /dev/null 2>&1 || true
  docker network rm "$name" > /dev/null 2>&1 || true
}
finish() {
  code=$?
  trap - EXIT
  [ $code = 0 ] || docker logs --tail 60 "$name-web" || true
  clean
  exit $code
}
trap finish EXIT

wait_for() {
  for _ in $(seq 90); do "$@" > /dev/null 2>&1 && return; sleep 1; done
  echo "FAILED: gave up waiting for: $*" >&2
  return 1
}
sql() { docker exec "$name-db" psql -X -U demos -d demos -v ON_ERROR_STOP=1 -At -c "$1"; }
run() {
  docker rm --force "$name-web" > /dev/null 2>&1 || true
  docker run --detach --name "$name-web" --network "$name" --publish "127.0.0.1:$port:3000" \
    --volume "$name-files:/data" --env DATABASE_URL="postgresql://demos:test@$name-db:5432/demos" \
    --env AUTH_SECRET=only-for-this-test-0123456789abcdef0123456789 \
    --env APP_URL="http://localhost:$port" "$1" > /dev/null
  wait_for curl -fs "http://localhost:$port/api/health"
}
tests() { E2E_BASE_URL="http://localhost:$port" pnpm --filter @kliki/e2e exec playwright test --no-deps "$@"; }

for old in "$@"; do
  printf '\n== From %s\n' "$old"
  docker network create "$name" > /dev/null
  docker run --detach --name "$name-db" --network "$name" --env POSTGRES_USER=demos \
    --env POSTGRES_DB=demos --env POSTGRES_PASSWORD=test postgres:18-alpine > /dev/null
  # Over the network: while it sets itself up, it only listens inside its container.
  wait_for docker exec "$name-db" pg_isready -h "$name-db" -U demos -d demos
  run "ghcr.io/klikihq/kliki/web:$old"
  tests setup demos.spec.ts -g 'a fresh server|builds a five-step demo'
  before="$(sql 'SELECT count(*) FROM _prisma_migrations')"
  run "$new"
  after="$(sql 'SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL')"
  [ "$after" -gt "$before" ] || { echo "FAILED: the database was not updated" >&2; exit 1; }
  tests demos.spec.ts -g 'anyone with the link|the downloaded file plays|other sites can embed'
  echo "ok: $old was updated ($before to $after database changes)"
  clean
done
