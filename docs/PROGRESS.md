# Build progress

Read this first when continuing in a new session. The spec is `PROMPT.md`.

## Needs Bhavin

Things only the owner can do. Nothing here blocks the build.

- [ ] **Try the recorder in your own Chrome (and Edge).** Load it as described in `docs/extension.md`.
      Automated tests can't click Chrome's own permission windows or the toolbar button, so please check:
      Connect, the "other sites and new tabs" permission question, and the Alt+Shift+S shortcut.
- [ ] **Run `pnpm db:deploy` on your own dev database.** Phases 2 onwards add tables, and I never touch
      `demos`. Then restart `pnpm dev`.
- [ ] **Chrome Web Store and Edge Add-ons accounts**, if you want people to install the recorder from a
      store. Until then it is loaded as an unpacked extension.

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

## Phase 0: foundation — done 2026-12-23, approved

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
- [x] CI (`.github/workflows/ci.yml`): lint, format, types, unit tests, licences, audit, browser tests, Docker + browser tests against the container, gitleaks. Runs on GitHub (private repo `Codexlab-Enterprise/kliki`) since 2026-12-24.
- [x] Seed data (`pnpm db:seed`, development only).
- [x] `LICENSE` (AGPL-3.0), `packages/schema/LICENSE` (MIT), `THIRD_PARTY_LICENSES.md` (checked by `pnpm run licenses`).

### Decisions worth knowing

- Migrations in Docker use `docker/migrate.mjs` instead of the Prisma CLI (saves over 200 MB). It keeps Prisma's own records, so `prisma migrate` still works on the same database; checked with `prisma migrate status` and `migrate diff`.
- All pages render per request (`dynamic = 'force-dynamic'` in the root layout); the build needs no database or secrets.
- `pnpm-workspace.yaml` overrides `effect` and `mysql2` to patched versions. Both come from the Prisma CLI and aren't in the built app.
- ESLint 10 is newer than some plugins in `eslint-config-next` declare; pnpm warns about peers, lint works.
- `@aws-sdk/*` pinned to `~3.1195.0` because pnpm's minimum release age blocked a one-day-old release. Loosen later.

### Not done or not verified in Phase 0

- Real S3, real SMTP delivery and real Google sign-in haven't been tried.
- No file upload/download route yet (nothing uses files until Phase 1).

## Phase 1: screenshot demos — done 2026-12-23, approved

- [x] Upload screenshots (drop, paste, choose). The real type, size and dimensions are checked, SVG is refused, files are re-encoded, and the server picks the file names. Resized copies are made for the player.
- [x] Editor on a Yjs document (one computer for now): step list with drag and keyboard reorder, multi-select, copy and paste between demos in a workspace, undo/redo per gesture, shortcuts (`?`).
- [x] Hotspots (click, drag, keys; pulse, ring, box; caption side), captions, Next button text, end screen with call to action, autoplay.
- [x] Blur and cover. They are applied to the stored image; the original and every derived size are deleted.
- [x] Workspace theme (colour with contrast check, font, rounding, hotspot style, logo).
- [x] Player: plain TypeScript, MIT, 5.7 KB gzipped (budget 40 KB). Keyboard, screen reader live region, ≥44 px tap areas, works at 390 px.
- [x] Autosave: binary Yjs updates, offline and retry, warns before leaving with unsaved changes.
- [x] Publish creates an immutable version (a database trigger refuses changes). Version list, restore into the editor, make an older version live.
- [x] Links: unlisted or public, password (hashed, rate-limited, signed cookie), expiry date, unpublish. Random public ids.
- [x] Embeds: inline, pop-up and floating button, with code for HTML, React, WordPress, Shopify and Webflow. Workspace list of allowed sites.
- [x] Standalone HTML export that plays offline under a strict CSP; import of that file. Format documented in `docs/demo-format.md`.
- [x] Unreferenced files are deleted by a background job (pg-boss, every 15 minutes).
- [x] User guide: `docs/guide.md`.

### Decisions worth knowing

- The draft is a Yjs document stored as one binary blob; published versions are plain JSON (`DemoContent` in `packages/schema`). There are no step or hotspot tables.
- Blur and cover rewrite the asset in place (same id, new file). This also changes published versions that use the image; the confirm dialog says so. That is the only way to meet "restoring a version must not bring back redacted content".
- Background jobs run inside the web process (`BACKGROUND_JOBS=on`, the default). No separate worker yet.
- Allowed-sites entries have no scheme (`example.com`, `*.example.com`); on an https server the browser then only allows https pages. No sites listed means any site (`frame-ancestors *`).
- Limiting a demo to approved email addresses needs viewer sign-in and is left for Phase 3; the settings page says so.
- "Prototype import" is import of our own exported file, since no `prototype.html` was supplied.
- Viewers (the role) who open a demo in the editor are sent to the preview.
- `pnpm test` no longer runs the browser tests; use `pnpm build:web && pnpm test:e2e`.
- Images unused for 24 hours are deleted. If you undo a step deletion after that, the editor reports the image is missing.

### Not done or not verified in Phase 1

- Real S3 storage is still untested (local storage is tested).
- First GitHub CI run (2026-12-24) found two CI setup mistakes and one real bug: the preview's sign-in redirect used the internal address behind Docker. All fixed; CI is green.
- The editor is made for a computer; on a phone it works but isn't comfortable.
- The close button label in the embed script's pop-up is English only.

### After approval

- Moving between steps no longer flashes: the player keeps the current step until the next image is ready.

## Phases 2, 3 and 3.5: working agreement

The owner approved Phase 1 and asked for Phases 2, 3 and 3.5 to be built one after the other without
waiting for approval in between. Each phase: plan here, build, run every check, update this file,
commit, push, wait for green CI, continue. Everything else in `PROMPT.md` still applies.

## Phase 2: browser recorder — done 2026-12-23

- [x] Extension for Chrome and Edge (`apps/extension`, guide in `docs/extension.md`): connect, record, pause, undo, hide parts, finish, cancel, save the screen with a shortcut.
- [x] A picture from before each click, a hotspot from the clicked element, and a suggested caption.
- [x] Works across page loads, single-page apps, shadow DOM, dialogs, embedded pages from other sites and new tabs.
- [x] Private text hidden in the page before each picture: fields, emails, phone numbers, repeated typed text, picked parts.
- [x] Steps are kept on the computer until uploaded. A crash or lost connection loses nothing.
- [x] Server: approval page, revocable recorders, recording-only tokens. Each server offers the matching extension as a download.

**"Done when" result: met.** `e2e/tests/recorder.spec.ts` records ten steps on each of three different
web apps with the real extension in real Chromium. All 30 steps have the right picture, caption and
hotspot. None of the typed values is in the draft, any database table, the editor document, or the
extension's own storage. A separate test compares pictures of two pages whose private values differ:
fields, emails, phone numbers, SVG text, closed shadow DOM and picked parts are identical to the pixel.

### Found and fixed by those tests

- A click in an embedded page could lose its position if the step was saved first.
- A picture taken while the page was still changing could count as current without a warning.
- Blurred text still left a faint trace, so hidden parts are now fully invisible in pictures.

### Not done or not verified in Phase 2

- The three web apps are small ones made for the tests, not public products.
- The test build starts with access to all sites. The normal build's permission question, toolbar
  button and "record this page too" need a person: see "Needs Bhavin".
- Not tried in Edge.
- HTML capture isn't built (a later phase), so the recorder doesn't mention it.
- Text drawn on a `<canvas>`, in images or in videos can't be recognised. The guide says so.
- Playwright's imitation of a high-resolution screen stops clicks reaching other sites' embedded pages.
  Real 1x, 1.5x and 2x scales work, so the tests use a real 2x scale.

### Plan

1. `packages/schema`: the recorded-step format shared by extension, server and (Phase 3.5) worker.
2. `packages/capture`: naming elements, caption suggestions, hotspot from an element's box, masking.
   Used by the extension now and by prompt-based recording later.
3. Server: `RecordingDevice` (revocable token, stored as a hash, recording only), `Recording` and
   `RecordingStep`; `/api/recorder/*`; the approval page; a page listing connected recorders.
4. `apps/extension` (WXT, Manifest V3): connect, start, on-page control, capture queue, masking, pick
   parts to hide, IndexedDB recovery, upload with retry.
5. Tests: three different web apps in `e2e/`, ten steps on each in a real Chromium with the real
   extension, checked against the stored images and data. Search everything stored for typed values.

### Risks

- **"The screen before the click."** Chrome's capture is slow and limited to 2 a second, so capturing
  on click is too late. The recorder captures whenever the page settles, and a click uses the newest
  settled picture. If the page changed since, the step is kept and marked "check this picture".
- **Typed values in pictures.** Fields show dots while recording, so the text is never in a picture.
- **Permissions.** `activeTab` ends when the tab moves to another site. Following to other sites and
  new tabs needs an optional permission, asked for only when that option is ticked.

### Decisions

- Sign-in uses `chrome.identity.launchWebAuthFlow` with a one-time code and PKCE. The code can only
  reach the extension that asked, so a forwarded approval link is useless to anyone else.
- `/api/recorder/*` accepts the bearer token only, never cookies.
- A step's element label, role, page title and window size are kept on the server with the recording.
  They are not part of the demo format, so they never appear in links or exported files.
- Page addresses are not stored: they often hold tokens and ids.
