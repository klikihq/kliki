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

Put overrides in a `.env` file next to `compose.yaml`. `.env.example` explains each one.
The ones you are most likely to set:

| Setting                                    | Default                 | Notes                                                                                                            |
| ------------------------------------------ | ----------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `APP_URL`                                  | `http://localhost:3000` | The address people type. Sign-in checks requests come from here, so it must match exactly.                       |
| `PORT`                                     | `3000`                  | Port on this computer.                                                                                           |
| `SETUP_TOKEN`                              | empty                   | If set, creating the administrator asks for this code. Use it when the server is reachable before you set it up. |
| `ALLOW_REGISTRATION`                       | `false`                 | `true` lets anyone who can reach the server create an account.                                                   |
| `SMTP_*`                                   | empty                   | Lets admins send invites by email. Without it, invites are links to copy.                                        |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | empty                   | Adds "Continue with Google". New Google users still need an invite.                                              |
| `STORAGE_DRIVER`, `S3_*`                   | local folder            | Use any S3-compatible storage instead of the `files` volume.                                                     |
| `TRUST_PROXY`                              | `false`                 | See below.                                                                                                       |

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

## Data and backups

| Volume    | Holds                                              |
| --------- | -------------------------------------------------- |
| `db`      | The PostgreSQL database                            |
| `files`   | Uploaded files (when `STORAGE_DRIVER=local`)       |
| `secrets` | The generated database password and sign-in secret |

Back up all three. Losing `secrets` signs everyone out and locks the app out of its own database.

```sh
docker compose exec db pg_dump -U demos demos > backup.sql
```

## Updating

```sh
git pull
docker compose up -d --build
```

Database changes are applied automatically when the app starts.

## Without Docker

Run `pnpm build`, then start `apps/web/.next/standalone/apps/web/server.js` with
`node --require ./client-ip.cjs server.js` from that folder (`pnpm --filter @kliki/web start` does this).
The app refuses to start in production without that preload, because login rate limits need it.
Apply migrations first with `node docker/migrate.mjs packages/db/prisma/migrations`.
