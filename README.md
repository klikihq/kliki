<p align="center"><img src="packages/brand/assets/logo.svg" alt="Kliki" width="200"></p>

<p align="center"><strong>Click by click, they get it.</strong><br>Open-source interactive product demos.</p>

---

**Status: early development.** Working today; what's next is in [docs/PROGRESS.md](docs/PROGRESS.md).

- Record your product with a [Chrome and Edge extension](docs/extension.md). What you type is never recorded.
- Or [describe a demo in words](docs/prompt-recording.md) and watch a browser record it (experimental; needs your own AI key).
- Or upload screenshots, then [edit](docs/guide.md): hotspots, captions, blur, themes.
- Publish as a link, embed it, or download one HTML file that works offline.
- See [who watched and where they stopped](docs/analytics.md), collect leads with forms, and send them on with [webhooks](docs/webhooks.md).
- Workspaces with roles and invites.

## Run it

```sh
docker compose up -d
```

Then open <http://localhost:3000> and create the administrator. Details, settings and backups:
[docs/self-hosting.md](docs/self-hosting.md).

## Develop

Needs Node 24 (see `.nvmrc`), pnpm 11 and Docker.

```sh
pnpm install
cp .env.example .env        # then set AUTH_SECRET: openssl rand -hex 32
pnpm db:up                  # PostgreSQL on 127.0.0.1:54329
pnpm db:deploy              # create the tables
pnpm db:seed                # optional: three example users, password dev-password-123
pnpm dev                    # http://localhost:3000
```

| Command                                            | Does                                                              |
| -------------------------------------------------- | ----------------------------------------------------------------- |
| `pnpm lint`, `pnpm typecheck`, `pnpm format:check` | Code checks                                                       |
| `pnpm db:test && pnpm test`                        | Unit tests (uses the `_test` database)                            |
| `pnpm build:web && pnpm test:e2e`                  | Browser tests against the built app (uses the `_e2e` database)    |
| `pnpm test:recording`                              | Prompt-based recording against the sample product                 |
| `pnpm run licenses`                                | Checks dependency licences and rewrites `THIRD_PARTY_LICENSES.md` |

Layout: `apps/web` (Next.js app), `apps/extension` (browser recorder), `apps/sample-app` (a made-up product for tests), `packages/*` (ai, autopilot, brand, capture, db, doc, i18n, netguard, player, schema, storage, ui), `e2e`
(Playwright), `docker` (image and migrations).

## Privacy

No telemetry. Nothing is sent anywhere unless you configure it (email, Google sign-in, S3, webhooks, AI).
What your own server stores about viewers is in [docs/analytics.md](docs/analytics.md).
Build tools' own usage reporting is switched off in `.env.example` and the Docker image.

## Licence

[AGPL-3.0](LICENSE). The demo file schema (`packages/schema`) is [MIT](packages/schema/LICENSE)
so other tools can read and write demo files. Third-party licences: [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).
