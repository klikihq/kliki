# Configuration

Settings are environment variables. With Docker, put them in the file `.env`, in `~/kliki` if you used
`install.sh` and else next to `compose.yaml`, and run `docker compose up -d` there. Without Docker, the same names go in `.env` in the main folder. Everything
has a working default with Docker, so set only what you want to change.

The app checks its settings at the start and stops with a clear message if one is wrong.

Appearance, embedding, viewer privacy, webhooks and AI are set inside the app, per workspace.

## Address and accounts

| Setting                                    | Default                 | What it does                                                                                                                                                                       |
| ------------------------------------------ | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `APP_URL`                                  | `http://localhost:3000` | The address people type, without a slash at the end. Links, cookies and sign-in checks use it, so it must match exactly.                                                           |
| `PORT`, or `KLIKI_PORT` with `install.sh`  | `3000`                  | Port on this computer.                                                                                                                                                             |
| `HOSTNAME`                                 | `127.0.0.1`             | Without Docker: which network address to listen on.                                                                                                                                |
| `SETUP_TOKEN`                              | empty                   | If set, creating the administrator asks for this code. Use it when others can reach the server before you set it up.                                                               |
| `ALLOW_REGISTRATION`                       | `false`                 | `true` lets anyone who can reach the server create an account.                                                                                                                     |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | empty                   | Adds "Continue with Google". Redirect address: `<APP_URL>/api/auth/callback/google`. New people still need an invite.                                                              |
| `ZANOO_CLIENT_ID`, `ZANOO_CLIENT_SECRET`   | empty                   | Only to connect [Zanoo](webhooks.md#whatsapp-with-zanoo) from a server without an `https` address. Zanoo gives them out. Redirect address: `<APP_URL>/api/connect/zanoo/callback`. |

## Secrets and database

Docker makes these by itself; `install.sh` puts them in `.env`, with the database password as
`POSTGRES_PASSWORD`. Set them only without Docker, or for your own database.

| Setting        | What it does                                                                                                                                                                                                                          |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AUTH_SECRET`  | At least 32 random characters (`openssl rand -hex 32`). Signs sessions and file links and locks saved keys. **If it changes**, everyone signs in again, and saved AI keys, webhook secrets and remembered sign-ins become unreadable. |
| `DATABASE_URL` | PostgreSQL address. The project is tested with PostgreSQL 18.                                                                                                                                                                         |

## Email

Without email, invites are links you copy, and demos can't be limited to approved addresses.

| Setting                      | Default | What it does                                                                                    |
| ---------------------------- | ------- | ----------------------------------------------------------------------------------------------- |
| `SMTP_HOST`                  | empty   | Your mail server. Setting it switches email on.                                                 |
| `SMTP_FROM`                  | empty   | Sender, such as `Demos <demos@example.com>`. Required with `SMTP_HOST`.                         |
| `SMTP_PORT`                  | `587`   |                                                                                                 |
| `SMTP_SECURE`                | `false` | `true` for port 465. With `false`, the connection is still encrypted when the server offers it. |
| `SMTP_USER`, `SMTP_PASSWORD` | empty   | Sign-in for the mail server, if it needs one.                                                   |

## Files

| Setting                                    | Default        | What it does                                                                               |
| ------------------------------------------ | -------------- | ------------------------------------------------------------------------------------------ |
| `STORAGE_DRIVER`                           | `local`        | `local`: a folder (the `files` volume with Docker). `s3`: S3-compatible storage.           |
| `STORAGE_LOCAL_PATH`                       | `./data/files` | The folder, without Docker.                                                                |
| `S3_BUCKET`                                | empty          | Keep the bucket private; links are signed.                                                 |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | empty          | Required with `s3`.                                                                        |
| `S3_REGION`                                | `us-east-1`    |                                                                                            |
| `S3_ENDPOINT`                              | empty          | Empty for AWS. The address for other services. Viewers' browsers must be able to reach it. |
| `S3_FORCE_PATH_STYLE`                      | `false`        | Most self-hosted S3 services need `true`.                                                  |

Files aren't moved when you switch. Choose before you start, or copy them yourself, keeping their names.

## Network

| Setting                 | Default | What it does                                                                                                                                                                                              |
| ----------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TRUST_PROXY`           | `false` | `true` reads the visitor's address from your reverse proxy. Only when the proxy is the only way in; see [self-hosting.md](self-hosting.md).                                                               |
| `ALLOW_PRIVATE_NETWORK` | `false` | `true` lets webhooks, AI, speech and "Record with AI" reach private addresses and plain `http`. **This removes a protection:** everyone who can set those up can then reach services inside your network. |

## Record with AI

See [prompt-recording.md](prompt-recording.md).

| Setting                                    | Default                                  | What it does                                                                                                                          |
| ------------------------------------------ | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `COMPOSE_PROFILES`                         | empty                                    | Docker only. `recording` starts the browser container.                                                                                |
| `BROWSER_SERVER_URL`                       | Docker: `ws://browser:3000/`. Else empty | A browser server elsewhere. Empty: the app starts a browser itself.                                                                   |
| `BROWSER_PROXY_HOST`, `BROWSER_PROXY_PORT` | `web`, `3128`                            | How that browser server reaches the app's checking proxy. Not passed on by `compose.yaml`, where the defaults are right.              |
| `BROWSER_SANDBOX`                          | `on`                                     | Only without a browser server. `off` **removes a protection:** a page that breaks out of the browser gets the same access as the app. |

## Running it

| Setting                      | Default | What it does                                                                                                                       |
| ---------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `BACKGROUND_JOBS`            | `on`    | Sends webhooks and cleans up inside the app. With several copies of the app, `off` is possible on all but one.                     |
| `WEB_IMAGE`, `BROWSER_IMAGE` | empty   | Docker only, in a copy of the source code. Ready-made images from a release instead of building; see [upgrading.md](upgrading.md). |

`NEXT_TELEMETRY_DISABLED`, `TURBO_TELEMETRY_DISABLED` and `CHECKPOINT_DISABLE` in `.env.example` keep the
build tools' own usage reporting off. `TEST_DATABASE_URL` and `E2E_DATABASE_URL` are for developers; those
databases are wiped by tests.
