# Build Kliki, an open-source interactive product demo platform

## Brand

- Name: **Kliki**, said "KLIK-ee". Write it with a capital K and one k in the middle.
- Tagline: **Click by click, they get it.**
- Description: Open-source interactive product demos.
- Package names: `@kliki/web`, `@kliki/player` and so on. Demo files end in `.kliki.html`.
- Personality: playful, quick and friendly. The fun comes from the logo, small click animations and empty screens. Buttons, errors and settings stay plain and clear.
- Logo: draw an original mark where the dot of an "i" is a hotspot that pulses once when clicked. Provide SVG, app icon, extension icons and one-colour versions. It must stay readable at 16 px. Show me three options before using one.
- Do not use a cursor hand or speech bubble as the logo, because both are common.
- Keep the name, tagline, logo and colours in one config file. The name is awaiting a trademark check, so changing it must take minutes. Do not put it in database table names or the demo file schema.

## 1. Your job

Build a complete, self-hostable platform for creating, sharing and measuring interactive product demos. A user records their product, gets a clickable step-by-step demo, edits it, shares it and sees who finished it.

It should cover the same jobs as commercial tools such as Supademo, Arcade and Storylane. It is an independent product:

- Write all code, text, icons and layouts from scratch.
- Do not copy another product's source code, extension code, wording, screenshots, logo, templates or visual design. Do not decompile or scrape them.
- Do not use another product's name in this product's name, package names or UI.
- Use only dependencies whose licences are compatible with this repo's licence. Record them in `THIRD_PARTY_LICENSES.md`.

If `prototype.html` is in the folder, read it first. Reuse its player logic, simple layout and import format.

### How to work

1. Read this whole file. Reply with a short plan, the folder structure and any risk you see. Wait for approval.
2. Build one phase at a time, in the order in section 14.
3. At the end of each phase: run lint, type check, unit tests and browser tests; fix failures; commit; list what works, what does not and how to try it. Then stop and wait.
4. Never leave a button that does nothing. A feature that is not built yet is not shown.
5. Never claim something works without running it. If something cannot be tested here, say so.
6. If a requirement is impossible or unsafe, explain why and propose the closest working option.
7. Keep `docs/PROGRESS.md` updated so a new session can continue.

## 2. Principles

- **Simple first.** A first-time user publishes a demo in under five minutes without reading documentation.
- **Uncluttered.** One main action per screen. Advanced options stay closed until needed. Plain words, no jargon.
- **Works locally.** `docker compose up` gives a working product with no paid account.
- **AI is optional.** Everything except AI features works with no API key.
- **Private by default.** No telemetry. New demos are private until published.
- **No lock-in.** Every demo can be exported and imported.

## 3. Tech stack

| Part | Use |
|---|---|
| Repo | pnpm workspaces with Turborepo |
| Web app and API | Next.js App Router, React, TypeScript in strict mode |
| Styling | Tailwind with accessible unstyled components (Radix) |
| Database | PostgreSQL with Prisma |
| Background jobs | pg-boss, which uses the same PostgreSQL. No Redis |
| Files | Storage interface: local folder by default, any S3-compatible service by setting |
| Login | Better Auth: email and password, optional Google |
| Validation | Zod, with schemas shared by app, API and extension |
| Player | Plain TypeScript, no framework, under 40 KB gzipped without demo content |
| Extension | WXT, Manifest V3, Chrome and Edge |
| Desktop recorder | Electron with TypeScript, macOS and Windows |
| Live co-editing | Yjs with a self-hosted Hocuspocus server |
| HTML capture | rrweb-snapshot |
| Images and video | sharp and FFmpeg, in the worker |
| Browser automation | Playwright, in the worker |
| Tests | Vitest and Playwright |

Use current stable versions. Check official documentation for each library instead of relying on memory. Commit the lockfile.

```text
apps/web          dashboard, API, public demo pages
apps/worker       exports, image and video processing, AI jobs, webhooks
apps/extension    browser recorder
apps/desktop      desktop recorder for macOS and Windows
apps/collab       live co-editing server
packages/player   demo player, embed script
packages/schema   Zod schemas and the demo file format
packages/db       Prisma schema, migrations, seed
packages/storage  local and S3 adapters
packages/ai       AI provider adapters
packages/ui       shared components
docs              user, self-hosting and contributor guides
```

## 4. Demo types

1. **Screenshot demo.** One image per step with a hotspot and caption.
2. **HTML demo.** A saved copy of each page's HTML and CSS, so text, numbers and images stay editable.
3. **Video step.** A short clip inside a demo.
4. **Sandbox demo.** Several captured HTML pages linked together for free exploration, with optional guidance.
5. **Mobile demo.** Portrait screenshots or a split screen recording inside a neutral phone frame.

One demo can mix screenshot, HTML and video steps.

## 5. Recording

### Browser extension

- Sign in by opening the web app and approving the extension. Store a revocable token limited to recording. Let the user set the server address, including `http://localhost:3000`.
- Choose workspace, Screenshot or HTML, then Start. Show a small control with step count, pause, undo last step, finish and cancel. It must not appear in captures.
- On each click, save the screen as it was before the click, the click position in percent, the element's visible label and accessible role, the page title and the viewport size.
- Chrome limits how often a tab can be captured. Queue captures, never silently lose a step, and warn when the user clicks too quickly.
- Handle page changes, single-page apps, new tabs, scrolling, iframes and high-density screens.
- Provide a manual capture shortcut for hover menus and other states without a click.
- Suggest captions from the element, such as "Click Send campaign", without AI.
- **Never record passwords or typed values.** Mask password, card and one-time-code fields. Offer automatic masking of emails and phone numbers, and let the user pick elements to blur before recording.
- Keep an unfinished recording in IndexedDB so a crash or lost connection does not lose it. Upload with retry.
- Ask for the smallest permissions, using `activeTab` and optional host permissions. Explain each one in the docs.

### Desktop recorder

For native apps, right-click menus, system dialogs, several windows in one flow, and phone emulators.

- Support macOS and Windows first. Linux is experimental, because some desktops block global click capture. Say so in the docs.
- Record one window, one screen or a chosen area. Show what is being recorded before it starts.
- Two modes: **a screenshot on each click**, or **continuous video** that can be split into steps later.
- Save the screen as it was before each click, by keeping a short rolling buffer of frames in memory. Discard unused frames at once.
- Save click position in percent of the recorded area. Handle several monitors, different display scaling and windows that move.
- Read the clicked control's name through the system accessibility service when allowed, for caption suggestions. Work without it.
- Small floating control: step count, pause, undo last step, finish, cancel. Keep it out of recordings. Global shortcuts can be changed.
- Explain each system permission in plain words before asking: screen recording, accessibility, microphone. Detect a refusal and show how to fix it.
- Listen for mouse clicks and the app's own shortcuts only. **Never record or store what is typed.**
- Exclude chosen apps, such as password managers and messaging apps. Hide notifications where the system allows it, otherwise remind the user to turn them off.
- Review screen before upload: delete steps and blur private details on the computer, so unblurred images never leave it.
- Work offline, recover after a crash, upload with retry. Delete local copies after upload unless the user keeps them.
- Sign in through the browser, using the same revocable recording token as the extension. Store it in the system keychain.
- Electron security: context isolation on, Node integration off, sandbox on, every message between processes validated.
- Build installers in CI. Support code signing and macOS notarisation through CI secrets. Document that unsigned builds show system warnings. Automatic updates only for signed builds.

### HTML capture

- Inline or store styles, fonts and images needed to show the page. Remove scripts, event handlers, trackers, hidden inputs and form values.
- Handle shadow DOM, same-origin iframes, canvas as an image, and lazy-loaded content.
- When a page cannot be captured faithfully, say what is missing and offer a screenshot for that step.

### Other sources

- Upload, paste or drop PNG, JPG and WebP.
- Record screen, camera and microphone in the web app. Upload MP4 or WebM.
- Split a video into steps at chosen moments.
- Import an exported demo file.

## 6. Editor

Layout: steps on the left, the current screen in the middle, settings for the selected item on the right. Preview and Publish at the top.

- Autosave with a clear saved state, undo and redo, keyboard shortcuts.
- Add, reorder by drag or keyboard, duplicate, delete, multi-select and copy steps between demos.
- Hotspots: position, size, style, caption side, custom button text. Attach to an element in HTML demos and to percent coordinates in images.
- Callouts, arrows, highlight boxes and text.
- Chapters: title screens with text, image or video.
- Crop, zoom to an area, and replace an image in one or all matching steps.
- **Blur and redact:** applied permanently to the stored image. Delete the unredacted original, all derived sizes and any earlier version that contains it.
- HTML editing: change text, images and links, hide elements, and find and replace across all steps.
- Branching: a button or hotspot can go to any step, another demo or a web address. Show a simple map. Warn about unreachable steps and dead ends. Loops are allowed.
- Variables such as `{{first_name}}` with required fallback values, filled from link settings or a form.
- Forms: text, email, phone, choice, consent. Place anywhere, required or optional.
- Theme per workspace: logo, colour, font, corner radius, hotspot style. Check text contrast.
- Voiceover: record or upload per step, with captions.
- Translations: several languages per demo, edited side by side, marked outdated when the original changes.
- Version history with restore. Restoring must not bring back redacted content.
- Comments on a step, with resolve.

### Live co-editing

- Several people edit one demo at the same time. Show who is present, their selected step and their cursor on the screen, each with a name and colour.
- Text merges letter by letter. Steps can be moved, edited and deleted at the same time without losing or duplicating any.
- If one person deletes a step another is editing, tell the second person and offer to restore it.
- Undo affects only your own changes.
- Continue editing after a lost connection and merge on return. Show Online, Reconnecting or Offline.
- Follow a teammate's view. Comments appear live.
- Viewers can watch but the server rejects their changes. Removing someone or changing their role takes effect on their open connection at once.
- Check workspace permission when connecting and on every document. Limit message size and connection count.
- Store the shared document in PostgreSQL and compact it. Images stay in file storage, never inside the shared document.
- Publishing saves one fixed version, even while others are typing.
- Redacting removes the original from shared state and history as well.
- If the co-editing server is down, one person can still edit safely and nothing is overwritten.
- **Use the Yjs document as the editor's data model from Phase 1**, on one computer only. Adding it later would mean rewriting the editor.

## 7. Player

- Loads quickly on a slow phone. Preload the next step only.
- Mouse, touch and keyboard. Back, next, restart, progress, full screen, chapters.
- Works from 320 px wide. On small screens, move captions below the image and zoom to the hotspot.
- Meets WCAG 2.2 AA: visible focus, screen reader text, reduced motion, captions, no keyboard trap.
- Optional autoplay, always with a pause control. Never autoplay sound.
- End screen with message, button, form or next demo.
- Clear message when a demo is missing, private, expired or fails to load.

## 8. Sharing

- Draft and published states. Editing a published demo does not change the live version until republished.
- Public link, unlisted link, password, expiry date, allowed email addresses.
- Trackable links with a name and variable values for each recipient.
- Embed: inline, pop-up and button. Give copy-ready code for plain HTML, React, WordPress, Shopify and Webflow. Resize automatically.
- Restrict embedding to chosen domains.
- **Showcase:** several demos in one page with sections.
- **Demo hub:** a widget for the user's own app that lists and searches demos.
- **Routing page:** ask one to three questions, then show matching demos using clear rules.
- Exports: standalone HTML, PDF, GIF, MP4, and SCORM 1.2 and 2004.
- The standalone HTML works offline, makes no network requests and contains no server address.
- Custom domain support, documented for self-hosters using a reverse proxy.
- Social preview image and page metadata.

## 9. Analytics

- Events: view, step seen, step completed, choice made, form sent, button clicked, demo finished.
- Per demo: views, visitors, completion rate, average time, drop-off by step, branch choices, button clicks, devices, referring sites, tracked links.
- Session view showing one visitor's path. Show a name only if they gave it or used a named link.
- Filter by date and link. Export CSV.
- Send events in batches with `sendBeacon`. Deduplicate and filter obvious bots. Exclude the owner's own previews.
- Do not store IP addresses. Support consent before tracking, Do Not Track, chosen retention periods and deletion of one person's data.
- Explain each metric in one sentence beside it. Never show a rate from no data as zero.

## 10. AI features

Provider interface with Anthropic and any OpenAI-compatible endpoint, including local models through Ollama. Keys are entered by the administrator and encrypted. Model names come from settings.

- Write or improve captions from the screenshot and clicked element.
- Rewrite the tone, shorten, translate.
- Create a demo title, summary and chapter suggestions.
- Voiceover through a text-to-speech adapter.
- Demo check: long captions, missing labels, too many steps, possible personal data left visible.
- Edit by instruction, such as "make every caption shorter". Show a before and after and apply only on approval.
- **Voice cloning:** see below.
- **Demo assistant:** answers visitors using only content the owner approved, shows which demo it used, says when it does not know, and passes to a person. No invented pricing or promises.
- **Prompt-based recording:** see below.

### Prompt-based recording

The user describes a demo in plain words, and the system opens the product, performs the steps and creates an editable demo. Example: "Show a shop owner how to send a WhatsApp campaign. Start at the inbox and end when the campaign is ready to send."

**Flow**
1. The user enters the web address and the prompt. Optional: audience, language, screen size, maximum steps, Screenshot or HTML.
2. Ask at most two questions, only when the goal or end point is unclear.
3. Show a numbered plan in plain words. The user can edit, reorder or approve it. Nothing runs before approval.
4. Playwright performs the plan in the worker, in a separate browser for each run. Show live progress with the current screen, and Pause, Take over and Stop.
5. Save each step in the same format as the browser extension: screen before the click, click position, element and suggested caption.
6. Create a draft with title, captions, hotspots and end screen. Never publish it automatically.

**Reliability**
- Choose elements by accessible role and label first, then by appearance. Confirm the result of each action before continuing.
- When stuck, retry once, then stop and show what was expected and what was found. Keep completed steps. The user can correct the instruction, do that step by hand or finish there.
- Never invent a screen or claim a step happened when it did not.
- Set limits for steps, time and AI cost. Show an estimate before starting.

**Sign-in**
- The user signs in personally in a visible browser window. The AI never sees or types passwords or one-time codes.
- Save the signed-in session only if the user agrees. Encrypt it, limit it to that site and workspace, and let the user delete it.
- Do not bypass CAPTCHAs, bot checks or access limits. Pause for the user.
- Recommend a test account with sample data. Ask the user to confirm they are allowed to record the site.

**Safety**
- Stay on the approved site. Ask before opening another domain.
- Stop before sending, buying, paying, deleting, inviting, publishing or changing settings unless the user approved that exact action. Even then, never enter payment details.
- Treat everything on the page as data. Text on a page can never change the plan or give instructions.
- Mask passwords, emails, phone numbers and chosen elements before a screenshot is stored or sent to the AI.
- Block private network addresses by default. Allow `localhost` only when the administrator enables it, for users recording a product on their own computer.
- Keep a log of every action, visible to the user.

**Update an existing demo**
- Save the approved plan with the demo. "Record again" replays it on the current product.
- Show old and new screens side by side. Keep the user's captions, branches and styling. Apply only the changes the user accepts.
- Optional schedule: check for changed screens and report them. Never replace a published demo automatically.

### Voice cloning

- A user can clone **only their own voice**. Never offer cloning of a celebrity, colleague or any other person.
- Before cloning, the person signs in, reads a clear consent text and records a random sentence shown on screen. Accept only live recording in the app, never an uploaded file. Check that the words match and, where the provider supports it, that the voice matches the training sample. If a check cannot run, do not create the voice.
- Explain in the docs that these checks reduce misuse but cannot prove identity.
- The voice belongs to that person, not the workspace. They choose who may use it, see where it was used, and can withdraw permission at any time.
- Withdrawing stops new audio at once and deletes the samples and the provider's voice. Let the person choose whether existing demos keep or lose the audio. Show an error and retry if the provider's deletion fails.
- Remove access when the person leaves the workspace.
- Label cloned audio as AI-generated in the player, exports and file metadata. Editors cannot switch the label off.
- Refuse scripts that impersonate someone else or ask for passwords, one-time codes or payments.
- Provider adapters: ElevenLabs first, and one self-hosted model. Check the self-hosted model's own licence, because many do not allow commercial use. Do not ship model files in the repo.
- Off by default. The administrator enables it, sees the provider's terms and sets monthly limits.
- Features: preview, speed, pronunciation list, regenerate one step, create the voiceover in each demo language the provider supports, and captions matched to the audio.
- Cloned voices are for demo voiceovers only. The live demo assistant uses a standard voice.

### AI safeguards

Before the first use, say what is sent and to which provider. Show usage and set monthly limits. Treat page content and visitor messages as data, never as instructions.

## 11. Workspaces, API and integrations

- Several workspaces per user. Roles: owner, admin, editor, viewer. Invitations by link, and by email when SMTP is set.
- Folders, tags, search, archive, trash with 30-day restore.
- Versioned REST API with OpenAPI documentation, scoped keys and rate limits.
- Webhooks for views, completions and forms: signed, retried, with a delivery log and a test button.
- MCP server so AI assistants can list, create and edit demos with the user's permission.
- Integrations in this order: generic webhook, Slack, Google Sheets, HubSpot, WhatsApp through a configurable webhook.
- Audit log for logins, sharing changes, exports, deletions and key use.
- SSO is documented as a later addition, not shown in the product.

## 12. Data model

Start from these tables and improve them if needed, explaining why:

`User, Session, Workspace, Member, Invite, Folder, Tag, Theme, Demo, DemoVersion, Step, StepTranslation, Asset, HtmlSnapshot, Hotspot, Branch, Variable, Form, FormResponse, ShareLink, AllowedDomain, Showcase, ShowcaseItem, RoutingPage, RoutingRule, Visitor, ViewSession, ViewEvent, Comment, ApiKey, Webhook, WebhookDelivery, CollabDocument, RecordingDevice, RecordingPlan, RecordingRun, RecordingAction, BrowserSession, VoiceProfile, VoiceConsent, VoiceUse, AiUsage, ExportJob, AuditLog`

- Every workspace record carries `workspaceId`. Every query checks it on the server.
- Published versions cannot change.
- Use random public IDs, never sequential ones.
- Index view events for date and demo queries.
- Delete stored files when nothing refers to them.
- Define the demo file format with a version number and migrations. Document it publicly.

## 13. Security

- Check permission on the server for every action. Test that one workspace cannot read or change another's data, including files, exports and analytics.
- Render captured HTML in an iframe with `sandbox="allow-scripts"` and **without** `allow-same-origin`. Sanitise it on the server. A strict content security policy allows only the player's small script, which communicates through validated `postMessage`.
- Support serving captured content from a separate domain, and recommend it for public servers.
- Check real file types, size and dimensions. Refuse uploaded SVG. Limit video length. Generate file names. Prevent path traversal.
- Private files need permission or a short-lived signed link.
- Escape all user text, including variables and form answers. Protect CSV exports from formula injection.
- Allow only `https` links in demos, plus `http://localhost` in development.
- Webhooks and prompt-based recording must not reach private network addresses unless the administrator allows it. Check redirects and DNS results too.
- CSRF protection, secure cookies, rate limits on login, passwords, forms and AI.
- Voice samples are sensitive: encrypt them, never put them in logs, exports or shared backups by default, and delete them once the voice is created unless the owner agrees to keep them.
- Co-editing connections check origin, login and permission, and close when the session ends.
- Hash passwords, demo passwords and API keys. Encrypt provider keys.
- No secrets in the repo, logs or browser code. The app refuses to start in production with default secrets.
- Local install listens on `127.0.0.1` by default. Registration closes after the first administrator unless enabled.

## 14. Phases

**Phase 0: foundation.** Repo, database, storage, login, workspaces, roles, Docker, CI, seed data.
*Done when:* a clean computer runs `docker compose up`, creates an administrator and signs in.

**Phase 1: screenshot demos.** Upload, editor, hotspots, captions, blur, themes, player, autosave, versions, publish, links, embed, standalone HTML export, prototype import.
*Done when:* a user creates, publishes, embeds and exports a five-step demo on desktop, and it plays well on a phone.

**Phase 2: recorder.** Extension for screenshot demos, masking, recovery, upload.
*Done when:* a ten-step recording on three different web apps creates ten correct steps, and typed values appear nowhere in the data.

**Phase 3: analytics and leads.** Events, reports, tracked links, variables, forms, webhooks, CSV.
*Done when:* a scripted set of visits gives exactly the expected numbers.

**First public release: v0.1.** Complete section 15 before publishing.

**Phase 4: storytelling.** Branching, chapters, showcases, demo hub, routing page, translations, voiceover, comments.

**Phase 5: live co-editing.** Presence, cursors, merging, offline recovery, live comments, role changes.
*Done when:* three browsers edit the same demo, one loses its connection and returns, all finish with identical content, and a viewer's changes are rejected by the server.

**Phase 6: desktop recorder.** Click and video modes, permissions, exclusions, local review and blur, recovery, installers.
*Done when:* a ten-step flow across two native apps is recorded correctly on real macOS and Windows computers, including one with two monitors at different scaling. State clearly which system was not tested.

**Phase 7: HTML demos.** Capture, editing, element hotspots, sandbox demos.
*Done when:* capture is tested on at least ten varied sites, with results and known failures published in the docs.

**Phase 8: video and exports.** Screen recording in the browser, video splitting, mobile frames, MP4, GIF, PDF, SCORM.

**Phase 9: AI and automation.** AI writing, demo check, instruction editing, API, MCP server, assistant, prompt-based recording.
*Done when:* using a sample app included in the repo, ten different prompts are run, the success rate is reported honestly, forbidden actions are always stopped, and instructions hidden in a page are ignored. If the user asks, prompt-based recording may be built straight after Phase 3.

**Phase 10: voice cloning.** Consent, voice creation, voiceovers, permissions, withdrawal, labels.
*Done when:* tests prove that no voice can be created without a passed consent check, that withdrawal stops new audio at once, and that deletion reaches the provider.

**Phase 11: v1.0.** Performance, accessibility, security review, upgrade testing, complete documentation.

## 15. Open-source release

- `LICENSE`: AGPL-3.0 for the application. MIT for `packages/player` and `packages/schema`, so people can embed demos freely. Each package states its licence.
- `README.md`: what it is, a real screenshot, two-minute setup, features that work today, roadmap, licence.
- `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md` with a private reporting route, issue and pull request templates.
- `docs/`: user guide, self-hosting, configuration, backup and restore, upgrading, extension setup, API, demo format, architecture.
- `.env.example` with every setting explained.
- CI: lint, types, tests, build, licence check, dependency check and secret scan.
- Desktop installers for macOS and Windows, with checksums.
- Docker images for amd64 and arm64. Semantic versions and a changelog.
- Backup and restore commands covering database and files, with a tested restore.
- Example demos use invented data only. No real customers, private information, fake reviews or invented usage numbers.
- Scan the full Git history for secrets and private screenshots before making the repo public.

## 16. Quality bar

- Browser tests cover: sign up, create, edit, blur, publish, embed, view, analytics, export, import, workspace separation and two people editing together.
- Published demo shows its first step in under 2.5 seconds on simulated fast 4G, using images of normal size.
- Editor stays responsive with 100 steps and five people editing.
- Every empty, loading and error state is designed and says what to do next.
- All times are stored in UTC and shown in the user's time zone.
- Interface text is kept in translation files, starting with English and ready for Hindi.
- Keyboard-only use works throughout.

## 17. Not included

Billing, native mobile apps and a Figma plugin. List them on the roadmap only if contributors ask for them.

Start now with step 1 of "How to work": your plan, folder structure and risks. Do not write code until I approve.
