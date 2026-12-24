#!/bin/sh
# Starts the web app: reads generated secrets, applies migrations, then runs the server.
set -eu

SECRETS_DIR="${SECRETS_DIR:-/secrets}"

if [ -z "${AUTH_SECRET:-}" ] && [ -r "$SECRETS_DIR/auth_secret" ]; then
  AUTH_SECRET="$(cat "$SECRETS_DIR/auth_secret")"
  export AUTH_SECRET
fi

if [ -z "${DATABASE_URL:-}" ] && [ -r "$SECRETS_DIR/db_password" ]; then
  DATABASE_URL="postgresql://${DB_USER:-demos}:$(cat "$SECRETS_DIR/db_password")@${DB_HOST:-db}:${DB_PORT:-5432}/${DB_NAME:-demos}"
  export DATABASE_URL
fi

if [ -z "${AUTH_SECRET:-}" ] || [ -z "${DATABASE_URL:-}" ]; then
  echo "Set AUTH_SECRET and DATABASE_URL, or mount the generated secrets at $SECRETS_DIR." >&2
  exit 1
fi

node /app/docker/migrate.mjs /app/migrations

# Inside the container the app listens on every interface. compose.yaml
# publishes it on 127.0.0.1 of the host only.
export HOSTNAME="${LISTEN_HOST:-0.0.0.0}"
cd /app/apps/web
exec node --require ./client-ip.cjs --require ./live.cjs server.js
