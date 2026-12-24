#!/usr/bin/env bash
# Kliki installer and updater, for macOS, Linux and Windows (inside WSL).
#   Install or update:  curl -fsSL https://kliki.in/install.sh | bash
#   Options, put before "bash":
#     KLIKI_DIR=~/kliki     where the settings and scripts go
#     KLIKI_PORT=3000       first installation only; later, change it in .env
#     KLIKI_VERSION=0.2.0   a certain version instead of the latest
# Running it again updates Kliki. It never replaces your secrets or deletes data.
set -euo pipefail

if [ -n "${KLIKI_BASE_URL:-}" ]; then
  BASE_URL="$KLIKI_BASE_URL"
elif [ -n "${KLIKI_VERSION:-}" ]; then
  BASE_URL="https://github.com/klikihq/kliki/releases/download/v${KLIKI_VERSION#v}"
else
  BASE_URL="https://kliki.in"
fi
DIR="${KLIKI_DIR:-$HOME/kliki}"
WAIT="${KLIKI_WAIT:-180}"

say()  { printf '%s\n' "$*"; }
fail() { printf '\nKliki was not installed or updated: %s\n' "$*" >&2; exit 1; }
secret() { od -An -N32 -tx1 /dev/urandom | tr -d ' \n'; }
setting() { sed -n "s/^$1=//p" .env | tail -n 1 | tr -d "\"'\r"; }
listening() { (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }

cleanup() { rm -f "$DIR/.compose.new.yml" "$DIR/.env.new"; }

# Everything is inside main, so a half-downloaded script does nothing.
main() {
  case "$(uname -s)" in MINGW*|MSYS*|CYGWIN*) fail "on Windows, run this inside WSL." ;; esac
  command -v curl >/dev/null 2>&1 || fail "curl is missing. Install it and try again."
  command -v docker >/dev/null 2>&1 || fail "Docker is missing. Get it from https://docs.docker.com/get-started/get-docker/ and try again."
  docker compose version >/dev/null 2>&1 || fail "Docker Compose v2 is missing. Update Docker and try again. In WSL, switch on WSL integration in Docker Desktop's settings."
  docker info >/dev/null 2>&1 || fail "Docker is not running, or you don't have permission to use it. Start Docker and try again."

  mkdir -p "$DIR" || fail "the folder $DIR could not be made."
  cd "$DIR"
  DIR="$PWD"
  if [ -e .git ] || [ -e compose.yaml ] || [ -e compose.yml ]; then
    fail "$DIR holds something else, such as a copy of Kliki's source code. Nothing was changed there. Choose another folder with KLIKI_DIR."
  fi

  if [ -f .env ]; then
    new=""
    if [ -z "$(setting AUTH_SECRET)" ] || [ -z "$(setting POSTGRES_PASSWORD)" ]; then
      fail "$DIR/.env has no AUTH_SECRET or POSTGRES_PASSWORD, so it isn't from this installer or is damaged. Put the right file back, or choose another folder with KLIKI_DIR."
    fi
    project="$(setting COMPOSE_PROJECT_NAME)"
    port="$(setting KLIKI_PORT)"
    port="${port:-3000}"
    if [ -n "${KLIKI_PORT:-}" ] && [ "$KLIKI_PORT" != "$port" ]; then
      say "Kliki stays on port $port. To change it, edit KLIKI_PORT in $DIR/.env and run this again."
    fi
  else
    new=1
    project="${COMPOSE_PROJECT_NAME:-}"
    port="${KLIKI_PORT:-3000}"
    case "$project" in [!a-z0-9]*|*[!a-z0-9_-]*) fail "COMPOSE_PROJECT_NAME is not valid." ;; esac
  fi
  case "$port" in *[!0-9]*|??????*) fail "KLIKI_PORT must be a number up to 65535." ;; esac
  project="${project:-kliki-app}"

  # Data without its password file would be locked out, so stop before touching it.
  if [ -n "$new" ] && docker volume inspect "${project}_db" >/dev/null 2>&1; then
    fail "Kliki's data is on this computer, but $DIR/.env is missing. Put that file back, or set KLIKI_DIR to the folder you used before. A backup has a copy of it:
  tar -xOf your-backup.tar env > \"$DIR/.env\""
  fi

  trap cleanup EXIT
  say "Downloading Kliki..."
  curl -fsSL --retry 3 "$BASE_URL/docker-compose.yml" -o .compose.new.yml ||
    fail "$BASE_URL/docker-compose.yml could not be downloaded. Check your internet connection."
  if ! grep -q '^name: kliki-app$' .compose.new.yml || ! grep -q '^volumes:' .compose.new.yml; then
    fail "the downloaded setup file is not valid."
  fi

  # Docker prefers settings of this shell to those in .env. Only .env should count.
  # shellcheck disable=SC2016
  for name in $(grep -o '\${[A-Z0-9_]*' .compose.new.yml | tr -d '${') \
    COMPOSE_PROJECT_NAME COMPOSE_FILE COMPOSE_PROFILES COMPOSE_ENV_FILES; do
    unset "$name"
  done

  if [ -n "$new" ] || [ "$(docker compose -p "$project" -f .compose.new.yml port web 3000 2>/dev/null)" != "127.0.0.1:$port" ]; then
    if listening "$port"; then
      if [ -n "$new" ]; then
        fail "port $port is already in use, perhaps by another Kliki. Choose another one:
  curl -fsSL https://kliki.in/install.sh | KLIKI_PORT=3001 bash"
      fi
      fail "port $port is already in use. Change KLIKI_PORT in $DIR/.env and run this again."
    fi
  fi

  if [ -n "$new" ]; then
    ( umask 077
      {
        echo "# Settings of Kliki. Keep this file private."
        echo "# After a change, run in this folder: docker compose up -d"
        echo "# All settings: https://github.com/klikihq/kliki/blob/main/docs/configuration.md"
        echo
        echo "# Don't change these two: your data can't be opened without them."
        echo "POSTGRES_PASSWORD=$(secret)"
        echo "AUTH_SECRET=$(secret)"
        echo
        echo "KLIKI_PORT=$port"
        [ "$project" = kliki-app ] || echo "COMPOSE_PROJECT_NAME=$project"
        echo
        echo "# When others use it through your own domain and reverse proxy:"
        echo "#APP_URL=https://demos.example.com"
        echo "#TRUST_PROXY=true"
        echo
        echo '# The browser for "Record with AI" (about 1 GB to download):'
        echo "#COMPOSE_PROFILES=recording"
      } > .env.new )
    mv .env.new .env
  else
    say "Kliki is already here. Updating it and keeping your settings and data."
  fi

  # Until this has worked, the version you have stays as it is.
  # A dropped connection is common with large downloads; what arrived isn't fetched again.
  tries=1
  until docker compose -f .compose.new.yml pull </dev/null; do
    [ "$tries" -lt 3 ] || fail "the Kliki images could not be downloaded. What you had is unchanged. Try again later."
    tries=$((tries + 1))
    say "The download broke off. Trying again..."
    sleep 3
  done
  # Backup and restore commands that fit this version.
  docker compose -f .compose.new.yml run --rm --no-deps --no-TTY --entrypoint tar web \
    -C /app/docker/release -cf - backup.sh restore.sh </dev/null 2>/dev/null | tar -xf - ||
    fail "the backup commands could not be taken from the image."
  chmod 755 backup.sh restore.sh
  chmod 644 .compose.new.yml
  mv .compose.new.yml docker-compose.yml

  docker compose up -d </dev/null || fail "Kliki could not start. If the port is in use, change KLIKI_PORT in $DIR/.env. Then run this again. To see more: cd \"$DIR\" && docker compose logs"

  say "Starting Kliki..."
  waited=0
  until curl -fsS --noproxy '*' --max-time 3 "http://127.0.0.1:$port/api/health" >/dev/null 2>&1; do
    if [ "$waited" -ge "$WAIT" ]; then
      printf '\nKliki is installed but has not answered yet.\nSee why:  cd "%s" && docker compose logs web\n' "$DIR" >&2
      exit 1
    fi
    waited=$((waited + 2))
    sleep 2
  done

  url="$(setting APP_URL)"
  say ""
  say "Kliki is ready: ${url:-http://localhost:$port}"
  say "Folder:  $DIR"
  say "Back up: \"$DIR/backup.sh\""
}

main "$@"
