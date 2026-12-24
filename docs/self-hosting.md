# Self-hosting

## Start

You need Docker with Compose v2. No accounts or paid services are needed. On macOS, Linux, or Windows
inside WSL:

```sh
curl -fsSL https://kliki.in/install.sh | bash
```

Open <http://localhost:3000> and create the administrator. The first account is the only one that
can be created without an invite.

This makes the folder `~/kliki`:

| File                      | What it is                                                                   |
| ------------------------- | ---------------------------------------------------------------------------- |
| `.env`                    | Your settings, with a database password and a sign-in secret made for you.   |
| `docker-compose.yml`      | The setup. Updates replace it; put changes in `docker-compose.override.yml`. |
| `backup.sh`, `restore.sh` | See [backup.md](backup.md).                                                  |

**Keep `.env`.** Without it your data can't be opened. It is part of every backup.

Options go before `bash`:

```sh
curl -fsSL https://kliki.in/install.sh | KLIKI_PORT=3001 KLIKI_DIR=~/my-kliki bash
```

- `KLIKI_PORT`: another port, at the first installation. **To change it later**, edit `KLIKI_PORT` in
  `~/kliki/.env` and run `docker compose up -d` in that folder.
- `KLIKI_DIR`: another folder. Use the same one at every update.
- `KLIKI_VERSION`: a certain version, such as `0.2.0`, instead of the latest.

## From a copy of the source code

```sh
git clone https://github.com/klikihq/kliki.git && cd kliki
docker compose up -d
```

This builds the app, which takes a few minutes. On first start, the `secrets` service generates a database
password and a sign-in secret and keeps them in the `secrets` volume.

Such an installation is separate from one made by `install.sh`: other containers, other data. The installer
doesn't touch it. If both would use the same port, the installer stops and says so.

### Moving from there to install.sh

1. In the folder with the source code, make a backup and stop the old one. Its data stays.

   ```sh
   scripts/backup.sh ~/kliki-old.tar
   docker compose stop
   ```

2. Install, then put the backup in:

   ```sh
   curl -fsSL https://kliki.in/install.sh | bash
   ~/kliki/restore.sh ~/kliki-old.tar
   ```

3. If you had a `.env` file, copy your own lines from it to `~/kliki/.env`, such as `APP_URL` and email, and
   run `docker compose up -d` there. `PORT` is called `KLIKI_PORT` there. Leave out `WEB_IMAGE` and
   `BROWSER_IMAGE`.

Look around before you delete anything of the old one. If the source code is in `~/kliki`, choose another
folder with `KLIKI_DIR`.

## Settings

Put them in the `.env` file, in `~/kliki` or next to `compose.yaml`, then run `docker compose up -d` again. Most servers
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

Editing together uses a WebSocket connection to `/live` on the same address. Caddy and Traefik pass it on by
themselves. nginx needs these lines in the `location` block:

```nginx
proxy_http_version 1.1;
proxy_set_header Upgrade $http_upgrade;
proxy_set_header Connection "upgrade";
proxy_read_timeout 1h;
```

Without them people can still edit and everything is saved, but the editor says "Reconnecting…" and changes
from others appear only later.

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

| Volume    | Holds                                                                                     |
| --------- | ----------------------------------------------------------------------------------------- |
| `db`      | The PostgreSQL database                                                                   |
| `files`   | Uploaded files (when `STORAGE_DRIVER=local`)                                              |
| `secrets` | The generated database password and sign-in secret (with `install.sh` they are in `.env`) |

`backup.sh` puts all of it in one file and `restore.sh` puts it back:
[backup.md](backup.md). `docker compose down` keeps the volumes; `docker compose down --volumes` deletes
them.

## Updating

See [upgrading.md](upgrading.md).

## Coolify

**Not tested yet.** The setup file of a release needs no other files, so it should work in a "Docker Compose
Empty" resource: paste <https://kliki.in/docker-compose.yml>, remove the `ports:` part of `web`, give `web`
your domain with port 3000, and set:

| Setting             | Value                                                                          |
| ------------------- | ------------------------------------------------------------------------------ |
| `APP_URL`           | Your address, such as `https://demos.example.com`                              |
| `AUTH_SECRET`       | `openssl rand -hex 32`                                                         |
| `POSTGRES_PASSWORD` | Another `openssl rand -hex 32`. Only letters and digits.                       |
| `TRUST_PROXY`       | `true`                                                                         |
| `SETUP_TOKEN`       | A code of your choice, so nobody else creates the administrator before you do. |

"Record with AI" needs a profile and a closed-off network, which Coolify's documentation doesn't mention.
`backup.sh` and `restore.sh` don't fit there. Back up the database, the `files` volume and the secrets with
Coolify's own tools.

## Without Docker

Run `pnpm build:web`, then start `apps/web/.next/standalone/apps/web/server.js` with
`node --require ./client-ip.cjs --require ./live.cjs server.js` from that folder (`pnpm --filter @kliki/web start` does this).
The app refuses to start in production without that preload, because login rate limits need it.
Apply migrations first with `node docker/migrate.mjs packages/db/prisma/migrations`.
