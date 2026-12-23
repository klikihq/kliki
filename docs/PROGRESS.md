# Build progress

Read this first when continuing in a new session. The spec is `PROMPT.md`.

## Approved plan (2026-12-23)

Phase order: 0, 1, 2, 3, **3.5 (prompt-based recording, moved from Phase 9 at the owner's request)**,
v0.1 release (section 15), then 4–11.

Defaults taken because the open questions weren't answered at approval (confirm or change):

- v0.1 ships after Phase 3.5, with prompt-based recording marked experimental and hidden unless an AI key is set.
- No `prototype.html` exists, so the prototype import format is designed from scratch.
- Local `git init`; CI on GitHub Actions.
- The AI provider for the Phase 3.5 ten-prompt test is still to be decided.

Packages beyond the spec's list: `packages/brand`, `packages/i18n`. Planned for later phases:
`packages/netguard` (Phase 3.5 network rules), `apps/sample-app` (recording tests).
`packages/config` was dropped: shared settings live in the root `tsconfig.base.json` and `eslint.config.mjs`.

## Phase 0: foundation — done 2026-12-23, waiting for review

- [x] Logo: six options drawn (`docs/brand/logo-options/`); owner chose **C, Frame**.
- [x] Brand config in `packages/brand/src/brand.ts`; assets generated (SVG, one-colour, app icons, extension icons 16/32/48/128). Rename guide: `docs/brand.md`.
- [x] Monorepo (pnpm 11, Turborepo), strict TypeScript, ESLint, Prettier.
- [x] PostgreSQL + Prisma 7 schema and first migration. Tables use plain names.
- [x] Storage interface: local folder (signed links) and S3. S3 is unit-tested with signing only, not against a real bucket.
- [x] Better Auth: email and password; optional Google (not tried against Google yet).
- [x] First account becomes administrator via `/setup` (optional `SETUP_TOKEN`); registration then closed unless invited or `ALLOW_REGISTRATION=true`.
- [x] Workspaces, roles (owner, admin, editor, viewer), members, single-use invite links (7 days), invite by email when SMTP is set.
- [x] Server-side permission checks on every action; audit log of sign-ups, sign-ins, workspace, member and invite changes.
- [x] Login rate limits (5 a minute per address). The address comes from the connection, via `apps/web/client-ip.cjs`; production refuses to start without it.
- [x] Docker: `compose.yaml` generates secrets on first start, applies migrations (`docker/migrate.mjs`), publishes on 127.0.0.1 only.
- [x] CI (`.github/workflows/ci.yml`): lint, format, types, unit tests, licences, audit, browser tests, Docker + browser tests against the container, gitleaks. Not run on GitHub yet (no remote).
- [x] Seed data (`pnpm db:seed`, development only).
- [x] `LICENSE` (AGPL-3.0), `packages/schema/LICENSE` (MIT), `THIRD_PARTY_LICENSES.md` (checked by `pnpm licenses`).

### Decisions worth knowing

- Migrations in Docker use `docker/migrate.mjs` instead of the Prisma CLI (saves over 200 MB). It keeps Prisma's own records, so `prisma migrate` still works on the same database; checked with `prisma migrate status` and `migrate diff`.
- All pages render per request (`dynamic = 'force-dynamic'` in the root layout); the build needs no database or secrets.
- `pnpm-workspace.yaml` overrides `effect` and `mysql2` to patched versions. Both come from the Prisma CLI and aren't in the built app.
- ESLint 10 is newer than some plugins in `eslint-config-next` declare; pnpm warns about peers, lint works.
- `@aws-sdk/*` pinned to `~3.1195.0` because pnpm's minimum release age blocked a one-day-old release. Loosen later.

### Not done or not verified in Phase 0

- Real S3, real SMTP delivery and real Google sign-in haven't been tried.
- No file upload/download route yet (nothing uses files until Phase 1).
- CI has only been run locally piece by piece (same commands), not on GitHub.
