# Contributing

Thank you for helping. For anything bigger than a small fix, open an issue first, so nobody works on
something that won't fit. Security problems go to [SECURITY.md](SECURITY.md), not to an issue.

## Set up

You need Node 24 (see `.nvmrc`), pnpm 11 and Docker.

```sh
pnpm install
cp .env.example .env        # then set AUTH_SECRET: openssl rand -hex 32
pnpm db:up                  # PostgreSQL on 127.0.0.1:54329
pnpm db:deploy              # create the tables
pnpm db:seed                # optional: three example users, password dev-password-123
pnpm dev                    # http://localhost:3000
```

[docs/architecture.md](docs/architecture.md) explains where things are.

## Before you open a pull request

| Command                                            | Does                                                              |
| -------------------------------------------------- | ----------------------------------------------------------------- |
| `pnpm lint`, `pnpm typecheck`, `pnpm format:check` | Code checks                                                       |
| `pnpm db:test && pnpm test`                        | Unit tests (uses the `_test` database)                            |
| `pnpm build:web && pnpm test:e2e`                  | Browser tests against the built app (uses the `_e2e` database)    |
| `pnpm test:recording`                              | "Record with AI" against the sample product                       |
| `pnpm run licenses`                                | Checks dependency licences and rewrites `THIRD_PARTY_LICENSES.md` |

For the browser tests, run `pnpm --filter @kliki/e2e install-browsers` once. CI runs all of these.

## What we look for

- **Simple first.** One main action per screen, plain words, advanced options closed until needed.
- **No dead buttons.** A feature that isn't finished isn't shown.
- **Honest claims.** Say what you ran and what you couldn't test.
- **Interface text** goes in `packages/i18n/messages`, never in components. The product's name is written
  `{brand}`.
- **Accessible.** Everything works with a keyboard and has a readable name.
- **Private.** No telemetry, and no requests to other services unless the person running the server set
  them up.
- **Invented data only** in tests, screenshots and examples: no real people, customers or numbers.
- **Your own work.** Don't copy code, text, icons or designs from other products.
- **Dependencies** need a licence that fits AGPL-3.0; `pnpm run licenses` checks this. Fewer is better.
- **Database changes** are new migrations. Never edit one that was released.

Add a line under "Unreleased" in [CHANGELOG.md](CHANGELOG.md) when people using the app will notice the
change.

## Licence of your contribution

By contributing you agree that your work is published under the licence of the package it is in: MIT for
`packages/player`, `packages/page` and `packages/schema`, AGPL-3.0 for the rest. You keep your copyright.

## Making a release

1. Set the same version in every `package.json` and in `docker/release/docker-compose.yml`, and give it a dated
   section in `CHANGELOG.md`. `pnpm check:release` checks all of them. Run `pnpm run licenses`, because
   Dependabot's updates leave old version numbers in `THIRD_PARTY_LICENSES.md`.
2. When CI is green on `main`, tag that commit, such as `v0.2.0`, and push the tag.
3. The Release workflow builds and starts the images for amd64 and arm64, uploads them to the
   repository's container registry, and drafts a release with the recorder, `install.sh`, `docker-compose.yml` and
   checksums.
4. Read the draft, then publish it. After that its files can't be changed, and `v*` tags can never be moved or
   deleted, so a mistake needs a new version. From then on `install.sh` installs this version. Drafts and
   prereleases are never installed unless someone asks for that version.

Started by hand from the Actions page, the workflow only builds and tests.
