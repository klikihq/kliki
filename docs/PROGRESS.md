# Build progress

Read this first when continuing in a new session. The spec is `PROMPT.md`.

## Needs Bhavin

Things only the owner can do. Nothing here blocks the build.

- [ ] **Publish the first release, 0.2.0.** It replaces the 0.1.0 draft, which has no installer and must never
      be published. The steps are in `CONTRIBUTING.md`, "Making a release". Once only: delete the 0.1.0 draft,
      switch on private vulnerability reporting (Settings → Security), and make the two container packages
      public after the first push of images. On kliki.in, send `/install.sh` and `/docker-compose.yml` to the
      latest release.
- [ ] **Try the recorder in your own Chrome (and Edge).** Load it as described in `docs/extension.md`.
      Automated tests can't click Chrome's own permission windows or the toolbar button, so please check:
      Connect, the "other sites and new tabs" permission question, and the Alt+Shift+S shortcut.
- [ ] **Run `pnpm db:deploy` on your own dev database.** Phases 2 onwards add tables, and I never touch
      `demos`. Then restart `pnpm dev`.
- [ ] **Chrome Web Store and Edge Add-ons accounts**, if you want people to install the recorder from a
      store. Until then it is loaded as an unpacked extension.
- [ ] **An AI key, to measure "Record with AI" with a real model.** Put `ANTHROPIC_API_KEY=…` in `.env`
      (not in chat), then run `pnpm check:recording`. It runs the ten prompts and prints the score. It
      costs money, probably a few dollars. For the product itself, enter a key in Settings → AI.
- [ ] **Decide about Chrome's sandbox on this dev server.** It is blocked here, so "Record with AI" under
      `pnpm dev` needs one of the choices in `docs/prompt-recording.md`, "If the browser doesn't start".
- [ ] **Email settings (SMTP)**, if you want demos limited to approved email addresses or invites by
      email. The code by email is tested with a stand-in mail sender only, never a real mail server.
- [ ] **Check the "ask first" wording** (Settings → Viewer privacy) with someone who knows the privacy
      rules where you and your viewers are.

## v0.1 release — prepared 2026-12-24, never published

0.2.0 became the first public release.

Section 15 of the spec, without the desktop installers (Phase 6). Checked where it says so.

- [x] README with a real picture (`pnpm screenshot` takes it from a running app; the product in it is the
      made-up Harbour), two-minute setup, what works, roadmap, licence.
- [x] CONTRIBUTING, CODE_OF_CONDUCT, SECURITY, issue forms, pull request template.
- [x] New guides: configuration, backup, upgrading, API, architecture. A unit test fails when a setting is
      missing from `.env.example` or the configuration guide.
- [x] `scripts/backup.sh` and `restore.sh`: database, files and sign-in secret in one file. Restoring checks
      everything first and keeps the old data until the new is in place. `scripts/test-restore.sh` deletes a
      test installation and compares every row and file afterwards; it runs in CI.
- [x] One version for all packages (0.1.0), `CHANGELOG.md`, and `pnpm check:release` to compare them.
- [x] Release workflow: images for amd64 and arm64, each built and started on its own kind of processor;
      then a draft release with the recorder and checksums. By hand it only builds and tests.
- [x] Whole Git history scanned with gitleaks: nothing found. The only images ever committed are logos, icons
      and the README picture.
- [x] Fixed: long captions in the editor's step list were cut through the middle of a line.

Not verified: restoring a backup from an older
release; backups with S3 storage leave the pictures to the S3 provider, as the guide says.

## Approved plan (2026-12-23)

Phase order: 0, 1, 2, 3, **3.5 (prompt-based recording, moved from Phase 9 at the owner's request)**,
v0.1 release (section 15), then 4–11.

Defaults taken because the open questions weren't answered at approval (confirm or change):

- v0.1 ships after Phase 3.5, with prompt-based recording marked experimental and hidden unless an AI key is set.
- No `prototype.html` exists, so the prototype import format is designed from scratch.
- Local `git init`; CI on GitHub Actions.

Packages beyond the spec's list: `packages/brand`, `packages/i18n`. Added in Phase 3 and 3.5:
`packages/netguard` (network rules), `packages/ai`, `packages/autopilot`, `apps/sample-app` (recording tests).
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
- [x] CI (`.github/workflows/ci.yml`): lint, format, types, unit tests, licences, audit, browser tests, Docker + browser tests against the container, gitleaks. Runs on GitHub (private repo `klikihq/kliki`) since 2026-12-24.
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

## Phase 3: analytics and leads — done 2026-12-23

### Plan

1. **Format version 2**: forms on any step and on the end screen, and variables with fallbacks. Version 1
   files and versions still open (migration 1 → 2).
2. **Player**: forms, `{{variables}}`, an optional question before tracking, and an event sender. The
   downloaded file has no forms and sends nothing.
3. **Collecting**: `/api/t` (events) and `/api/f` (form answers), tied to a signed token from the page.
4. **Tracked links** with a name and variable values.
5. **Results** page per demo, visit pages, **Leads** page, CSV downloads.
6. **Privacy**: ask first (setting), Do Not Track, how long to keep, delete one person.
7. **Webhooks**: signed, retried, log, test button. `packages/netguard` blocks private addresses.
8. **Approved email addresses**: a one-time code by email. Promised in Phase 1; needs SMTP.

"Done when": a browser test runs a scripted set of visits and compares every number on the page.

### Risks

- **Numbers people can't trust.** Events carry a number within the visit, so a batch sent twice counts
  once. The server checks each step belongs to the version that was shown.
- **Fake events.** A visitor can always lie about their own visit. They can't add visits without
  loading the page, touch another demo, or flood it (rate and size limits).
- **Personal data.** Form answers sit in three places: leads, webhook deliveries, link names. Deleting a
  person has to reach all of them.
- **Webhooks as a way into the private network.** Addresses are checked at the moment of connecting,
  so a name that changes its address in between doesn't help. Redirects aren't followed.

### Decisions

- A visit is one page load that ran the player. A visitor is one browser, by a random id kept in it.
- Numbers come from the stored events each time, not from running totals, so they can be checked.
- Time counts only while the demo is on screen, and stops after a minute without any action.
- Members of the workspace who are signed in aren't counted, nor are previews or known bots.
- No IP address is stored. Rate limit keys are now a keyed hash instead of the address itself.
- Webhooks follow the Standard Webhooks signature, so existing libraries can check it.
- "Choice made" waits for branching in Phase 4; nothing mentions it until then.
- Slack, Sheets and HubSpot aren't in this phase's list. The generic webhook comes first in the spec.

### Built

- [x] Forms on steps and the end screen; `{{variables}}` with required fallbacks; demo format version 2.
- [x] Tracked links with a name and values. Neither appears in the address or the page.
- [x] Results per demo, single visits, filters by date (in the reader's time zone) and link, CSV.
- [x] Leads page with search, CSV and deletion of one person's data everywhere it is kept.
- [x] Ask first, Do Not Track, Global Privacy Control, how long to keep visits and answers.
- [x] Webhooks: signed, retried for about a day and a half, log, test, pause. `packages/netguard`.
- [x] Demos limited to approved email addresses.
- [x] Docs: `analytics.md`, `webhooks.md`, `demo-format.md`, `guide.md`.

### "Done when": met

- `e2e/tests/results.spec.ts` plays scripted visits in real browsers (a personal link that finishes, one
  phone that comes twice and leaves early, an automated browser, a crawler, a signed-in member) and
  compares views, visitors, finished, clicks, forms, steps, devices and links with the expected numbers.
- `apps/web/src/lib/analytics.test.ts` does the same with exact times, a repeated batch, batches that
  arrive together, and dates around a clock change.

### Checks run on 2026-12-23

Unit and integration tests, types, lint and format; browser tests against the built app (34 passed) and
against Docker compose (33 passed, 1 skipped: the invite-email test needs a mail server); licences; no
known vulnerabilities in runtime packages.

### Known limits

- "Choice made" and branch choices come with branching in Phase 4.
- On another website, browsers usually hide the owner's sign-in from the embed, so the owner's own
  views of an embed count. Explained in `docs/analytics.md`.
- A bot that pretends to be a person's browser is counted.
- Webhooks were tested against a local server, not against Zapier, Make or similar.
- Changing `AUTH_SECRET` makes webhook signing secrets unreadable; the webhooks must then be added again.
- The recorder's own steps don't fill in forms or variables; those are added in the editor.

## Phase 3.5: prompt-based recording — done 2026-12-23

- [x] AI settings per workspace: Anthropic or any OpenAI-compatible server, encrypted key, prices, limits per month and per recording, usage.
- [x] "Record with AI": describe, at most two questions, a plan to edit and approve with an estimate, a live view with Pause, Take over, Hide a part and Stop, then an unpublished draft.
- [x] The person signs in themselves; saving the sign-in is optional, encrypted, limited and deletable.
- [x] A log of every action. Finished steps survive a stop, a failure or a server restart.
- [x] "Record again" with old and new pictures side by side; only accepted ones are replaced.
- [x] A separate, closed-off browser container for Docker. A sample product and a stand-in AI for tests. Guide: `docs/prompt-recording.md`.

**"Done when" result: met with the stand-in AI only.** `e2e/recording` runs ten prompts against the
sample app: **9 of 10** gave the right demo. The tenth asks for something the app can't do and is
reported as stuck. All eight forbidden actions were stopped, and hidden instructions were ignored,
also by an AI set up to obey them. **No real model has been measured**, because there is no key: the
stand-in's plans are written by hand, so 9 of 10 says nothing about a real model.

### Found and fixed by the tests

- Refusing another site could ask the same question for ever.
- The production build left out part of the browser library; it is now included whole and loaded only when needed.
- After saving, some settings lists jumped back to their first choice while the page still held the
  other one. This also affected the viewer privacy form from Phase 3. Fixed in both.

### Fixed after the owner's first try (2026-12-24)

- The live view took one screenshot after another, about one a second. Chrome now sends a picture whenever
  the page changes, and each request waits for the next one, so a slow connection gets fewer pictures, not
  older ones.
- Buttons showed nothing until the next check. The server now answers as soon as something changes, the
  question closes when answered, and the page says when the AI is deciding.
- The same question twice in a row could leave its buttons greyed out.
- Settings → AI has a list of providers: Anthropic, OpenAI, Google, Mistral, xAI, OpenRouter, Ollama and
  "another". Only Anthropic has been used with a real key; for the others the addresses, models and prices
  come from their own documentation. A provider's thinking tokens are counted even if only its total has them.
- Costs were far too low when one price was 0 (the input price was, so $1.04 counted as $0.07). A price of 0
  or an empty one is now refused, except both at 0 for your own server. Tokens of a model that declined
  halfway are counted too.

### Not done or not verified in Phase 3.5

- No real AI provider was called: neither Anthropic nor OpenAI nor Ollama. The OpenAI protocol is
  tested against the stand-in, and the Anthropic adapter against a local server that answers the way
  its documentation says.
- Only the sample app was recorded, no public products. The phone and large screens have no browser test.
- "Record again" on a schedule and HTML recording aren't built, and aren't shown.
- **One unexplained failure.** In one of five Docker runs, a Phase 2 recorder test waited a minute on the
  extension's upload page. The evidence was overwritten, and it didn't come back in later runs, also not
  on a heavily loaded machine. Either the recorder marked a picture as unsure and waited for the person,
  as designed, or an upload was being retried. The test now follows the first and reports the second.
- Two recordings at once per server is a guess at what a small server can carry.

### Plan

1. `packages/ai`: one small interface ("ask, get an answer in this shape") with Anthropic and any
   OpenAI-compatible server. Settings per workspace: provider, model, key (encrypted), prices, monthly limit.
2. `packages/netguard`: a checking proxy. The recording browser can only reach the internet through it.
3. `packages/autopilot`: plans, reads pages, chooses, checks, masks and pauses. No database, so it can be
   tested on its own.
4. `apps/web`: AI settings, the "Record with AI" page (ask, plan, watch, take over), saved sign-ins,
   usage, "Record again" with old and new pictures side by side.
5. `apps/sample-app`: a made-up product with things that must not be pressed and pages with hidden
   instructions. It keeps a list of everything it was made to do, so tests can prove nothing happened.
6. A stand-in AI server for tests. It speaks the OpenAI-compatible protocol, so the shipped code has no
   test mode. It has an obedient setting that follows instructions found on pages.

### Decisions

- **The code decides what is safe, not the AI.** The AI only picks an element from a list. The code reads
  that element's real name, role, form and dialog, and stops for anything that sends, buys, pays, deletes,
  invites, publishes or changes settings. The AI may add a warning; it can't remove one.
- **Text typed into pages comes only from the approved plan**, never from the AI while it looks at a page.
  So a page can't make it type something.
- **Payment details, passwords and one-time codes are never typed**, whatever was approved.
- The browser runs on the server and the person sees and controls it through the app. For Docker it is a
  separate, optional container with no secrets and no way out except the checking proxy.
- The recording runs in the web process, like the other background jobs. A recording is tied to the server
  that started it; if that server restarts, the recording stops and its steps are kept.
- Only the person who started a recording can watch or control it. Saved sign-ins belong to that person,
  one site and one workspace.
- Cost limits need prices, so prices are part of the AI settings. Known Claude models are filled in.
- Shown only when AI is set up, and marked experimental.

### Risks

- **The ten-prompt success rate with the stand-in AI says that the machinery works, not how good a real
  model is.** That needs a real key. A command for it is part of this phase.
- Words that mean "send" or "delete" differ per language. The code knows several languages; for buttons it
  can't read it asks.
- A page can look finished when it isn't. After each action the result is checked, with one retry.
- Chrome's own sandbox isn't available on every server. It is on by default and must be switched off knowingly.

### Left out, on purpose

- HTML recording (Phase 5) and the optional schedule for "Record again". Neither is shown in the product.

## Phase 4: storytelling — done 2026-12-24

- [x] Branches: the next button, the hotspot or up to six choices lead to a step, the end, another demo or a
      web address. Loops are allowed. A map, and warnings for steps nobody reaches and dead ends.
- [x] Chapters with a text and a picture, and a chapter list in the player.
- [x] Voiceover per step, recorded or uploaded, with captions. Never starts by itself.
- [x] Translations side by side, marked missing or outdated. Viewers get their own language and can switch.
- [x] Comments on steps, with resolve.
- [x] Showcases, a demo hub widget with search, and routing pages with rules.
- [x] Choices in Results and in each visit.
- [x] Demo file format 3, with a migration from 2.

### Plan

1. `packages/schema`: format 3, the way through a demo, translations, pages. `packages/doc`: the same in the
   shared document, so undo and versions include all of it.
2. `packages/player`: choices, chapters, sound with captions, languages.
3. Server: recordings, comments, pages, choices in results, export and import.
4. Editor, Pages screens, docs, tests.

### Decisions

- **No tables for branches and translations**, although the spec suggests them. They are part of the demo, so
  versions stay fixed, undo covers them and offline files hold them.
- **One table for showcases and routing pages** instead of four. Both are read and written whole.
- **Voiceover is stored as plain WAV**, about 3 MB a minute. The browser converts it. That plays everywhere,
  needs no extra program on the server, and the server can check it completely.
- **Publishing needs the words of every recording.** It stops for buttons that lead nowhere. Unreachable steps
  and dead ends are only advice.
- **Showcases, hubs and routing pages have no script.** They are plain HTML and ordinary forms.
- Changes to a live page show at once, unlike demos. Such a page can't be saved in a broken state.
- In a downloaded file, buttons to other demos go to the end screen: the file must not contain the server's
  address.
- Answers to a form's choices are stored in the original wording, whatever language the viewer used.
- With branches the player hides "3 / 8", because no viewer passes all steps.

### Risks

- A demo with a lot of voiceover makes a large offline file.
- The share of people who finish says less about a demo with branches: one that leads away to another demo or
  site never reaches the end.

### Checks run on 2026-12-24

Lint, formatting, types, 312 unit and integration tests, licences, audit, production build, all 45 browser
tests and the recording suite. The player is 12 KB of its 40 KB. The new screens were also looked at, on a
computer and at 320 pixels.

### Not done or not verified in Phase 4

- **Chapters can't hold a video.** The spec asks for it; video comes in Phase 8.
- Recordings are not translated, only their words. AI voices and AI translation come in Phase 9.
- The player's small labels ("Full screen", "Chapters" and so on) are in English only.
- Comments appear when the page is opened or looked at again, not live. That is Phase 5.
- Views of showcases, hubs and routing pages themselves aren't counted.
- Tested in Chromium only, with a pretend microphone. Safari and Firefox, and a real microphone, were not tried.

## Installer — done and published with 0.2.0 on 2026-12-24

`curl -fsSL https://kliki.in/install.sh | bash` installs and updates Kliki from ready-made images. Everything
for it is in `docker/release/`; `docs/self-hosting.md` describes it.

### Decisions

- **The setup file names its exact version.** There is no `latest` image. The images are uploaded before the
  draft is published, but nobody gets them by default until then, because the installer fetches the file from
  the latest published release. `pnpm check:release` compares the version.
- **Its own project name, `kliki-app`.** `kliki` is what Docker calls the development database's project, and
  `demos-server` is an installation from the source code. Neither is touched.
- **Secrets are in `.env`**, not in a volume, so one file and one folder are what people have to keep.
- **`backup.sh` and `restore.sh` come out of the image**, so they fit the version. They use the same
  `docker/data.sh` as `scripts/`, so a backup from a source installation can be restored and that is the way to
  move over. Restoring keeps this computer's address, port and database password.
- An update downloads everything before it changes anything.

### Checked on 2026-12-24

- `scripts/test-install.sh`, also in CI: install, administrator, pictures, update, failed update, recreated
  containers, backup, deletion, restore, "Record with AI" with its closed-off browser, and each failure with its
  message. Run with bash 3.2.
- Moving over from a 0.1.0 source installation: same account, demo, pictures and sign-in secret.
- `scripts/test-restore.sh` still passes, and ShellCheck finds nothing.
- With the published files and images: the command on kliki.in from nothing, running it again, `KLIKI_VERSION`,
  backup and restore, and the closed-off browser of "Record with AI". A recording with the published images was
  not made. One download broke off; the installer said so, and running it again worked.
- The release workflow: images for amd64 and arm64, and the draft with its files and checksums.

### Not verified

- The installer on a real Mac, WSL and arm64. The arm64 images were built and started on GitHub. The bash is as old as on macOS, but its other commands differ a little.
- Coolify. The guide says so.
