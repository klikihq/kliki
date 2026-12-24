# Self-hosting

## Start

You need Docker with Compose v2. No accounts or paid services are needed.

```sh
git clone <this repository> && cd <folder>
docker compose up -d
```

Open <http://localhost:3000> and create the administrator. The first account is the only one that
can be created without an invite.

On first start, the `secrets` service generates a database password and a sign-in secret and keeps
them in the `secrets` volume. Nothing secret is stored in the repository.

## Settings

Put overrides in a `.env` file next to `compose.yaml`, then run `docker compose up -d` again. Most servers
need only `APP_URL`, `TRUST_PROXY` and perhaps email. Every setting is in
[configuration.md](configuration.md).

## Sharing it with others

The app listens on `127.0.0.1` only, so at first only this computer can reach it. To share it, put
a reverse proxy (Caddy, nginx, Traefik) in front of it with HTTPS, then set:

```sh
APP_URL=https://demos.example.com
TRUST_PROXY=true
```

`TRUST_PROXY=true` makes the app read the visitor's address from the last `X-Forwarded-For` entry
your proxy adds. Login rate limits depend on that address. Only turn it on when the proxy is the
only way to reach the app: anyone who can reach the app directly could otherwise choose their own
address.

## Demos on other websites

Published demos have a share link (`/d/…`) and an embed address (`/embed/…`) for other sites.
Embeds use `<APP_URL>/embed.js`, so `APP_URL` must be reachable from your visitors' browsers.

- By default any website may embed a workspace's demos. An admin can limit this in
  **Settings → Embedding**; browsers then refuse to show the demo inside other sites.
- The share link can never be put inside a frame.
- Demo pages run only this server's own player script, under a strict content security policy.
  Images come from file storage through links that expire after a few hours (one hour in the
  editor), so private files are never public.
- With S3 storage, browsers load images straight from the bucket, so the bucket's address must be
  reachable by visitors. The bucket itself stays private; every link is signed.

## Files

Uploaded screenshots are checked (PNG, JPEG or WebP only; never SVG), re-encoded without metadata
and stored under generated names, with smaller copies for phones. Blurring or covering part of an
image replaces the stored file and deletes the original and all its copies at once.

Images that no demo, version or theme uses any more are deleted after 24 hours (so undo still works
in an open editor). Deleting a workspace deletes its files straight away. If a deletion fails, it
is retried every 15 minutes.

## Data and backups

| Volume    | Holds                                              |
| --------- | -------------------------------------------------- |
| `db`      | The PostgreSQL database                            |
| `files`   | Uploaded files (when `STORAGE_DRIVER=local`)       |
| `secrets` | The generated database password and sign-in secret |

`scripts/backup.sh` puts all of it in one file and `scripts/restore.sh` puts it back:
[backup.md](backup.md). `docker compose down` keeps the volumes; `docker compose down --volumes` deletes
them.

## Updating

See [upgrading.md](upgrading.md).

## Without Docker

Run `pnpm build:web`, then start `apps/web/.next/standalone/apps/web/server.js` with
`node --require ./client-ip.cjs server.js` from that folder (`pnpm --filter @kliki/web start` does this).
The app refuses to start in production without that preload, because login rate limits need it.
Apply migrations first with `node docker/migrate.mjs packages/db/prisma/migrations`.
