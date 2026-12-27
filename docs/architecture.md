# Architecture

One web app, one PostgreSQL database and a place for files. There is no queue server, cache or separate
worker to run. "Record with AI" can add a browser container.

```
 viewer's browser ── /d/ID, /embed/ID ──┐
 editor's browser ── app, /api ─────────┤        ┌── PostgreSQL (data, jobs)
 browser recorder ── /api/recorder ─────┼── web ─┼── files: folder or S3
                                        │        └── webhooks, email, AI (if set up)
                                        │
                  recording browser ────┘  only through the app's checking proxy
```

## Where things are

| Folder                         | What                                                                                             |
| ------------------------------ | ------------------------------------------------------------------------------------------------ |
| `apps/web`                     | The Next.js app. Rules live in `src/lib`; pages, actions and routes call them                    |
| `apps/collab`                  | Live editing: passes changes and presence on between editors                                     |
| `apps/extension`               | The recorder for Chrome and Edge                                                                 |
| `apps/desktop`                 | The recorder for macOS, Windows and, experimentally, Linux                                       |
| `apps/sample-app`              | Harbour, a made-up product, and a stand-in AI, for tests                                         |
| `packages/schema`              | Shape and limits of a demo, a demo file and a recording. MIT                                     |
| `packages/player`              | Plays demos. Plain TypeScript without a framework, used by links, embeds and exported files. MIT |
| `packages/page`                | Saved web pages: capturing, cleaning, changing and showing them. MIT                             |
| `packages/doc`                 | The editor's data: one [Yjs](https://yjs.dev) document per demo                                  |
| `packages/capture`             | What every recorder shares: naming elements, captions, hotspots, hiding private details          |
| `packages/autopilot`           | Carries out a recording plan in a browser and decides what is safe. No database                  |
| `packages/studio`              | Product videos: the storyboard, its timing, the picture (WebGL) and the sound. No server         |
| `packages/ai`                  | One way to ask any AI provider for an answer in a fixed shape                                    |
| `packages/speech`              | One way to turn text into speech and back, and to make and delete voices, with any provider      |
| `packages/netguard`            | Keeps outgoing requests away from private networks                                               |
| `packages/storage`             | Files in a folder or in S3                                                                       |
| `packages/db`                  | Prisma schema and migrations                                                                     |
| `packages/ui`, `i18n`, `brand` | Buttons and fields; interface text; name, colours and logo                                       |
| `e2e`                          | Browser tests                                                                                    |
| `docker`, `scripts`            | Images, migrations at start, backup, checks                                                      |

## How a demo lives

1. **Draft.** The editor changes a Yjs document in the browser and sends small updates. The server merges
   them, checks the result against `packages/schema` and saves it. Other people's changes come through live
   editing, see below.
2. **Published version.** Publishing stores a fixed copy. Viewers only ever see that copy, never the draft.
3. **Page.** `/d/ID` and `/embed/ID` are small pages with the content as JSON and the player script. They
   don't load the app.
4. **Several demos.** `/p/ID` and `/embed/p/ID` are showcases and routing pages. Plain HTML and ordinary
   forms, made on the server, without any script.
5. **File.** An export has the player, content and pictures in one HTML file. See
   [demo-format.md](demo-format.md).

## Rules the code keeps

- **Access is checked on the server for every request**, in `src/lib`, by workspace role. Hiding a button is
  never the protection.
- **Uploads are not trusted.** Pictures are re-encoded without metadata, under names the server picks. SVG is
  refused. Recordings are turned into plain WAV by the browser; the server measures them and keeps only the
  sound. Films are turned into MP4 by the browser too. The server never decodes them: it copies the picture and sound
  tracks into a new file and leaves everything else out. Videos, GIFs and PDFs are made by the browser as well.
- **Files are private.** Every link to one is signed and expires.
- **Demo pages** run only the player, under a strict content security policy. Captions are shown as text.
- **Saved web pages are not trusted.** The server keeps only known elements, attributes and styles; scripts, forms
  that send and addresses of other sites are dropped. A page is shown in a frame with `sandbox="allow-scripts"`
  and **without** `allow-same-origin`, so it has no access to Kliki, its cookies or the page around it. Its own
  content policy runs one script, ours, and loads only signed files. The two sides talk through a private
  message channel, and every answer is checked. See [web-pages.md](web-pages.md).
- **Publishing takes changes for real.** Before a version or a file is made, changed words and pictures are
  written into a new copy of the page. Viewers never get what was there before.
- **Blur is permanent.** It replaces the stored picture and deletes the original.
- **Addresses people type in** (webhooks, AI, sites to record) are checked at the moment of connecting, on
  the real IP address.
- **Saved secrets** are encrypted with keys derived from `AUTH_SECRET`, a different one per purpose.
- **In "Record with AI" the code decides what is safe.** The AI only points at an element. See
  [prompt-recording.md](prompt-recording.md).
- **AI only proposes texts.** It gets numbered texts and may answer with those numbers only; the editor applies what a
  person ticked. The assistant for visitors shows an answer only after its quotes, numbers and links were found in the
  approved texts. See [assistant.md](assistant.md).
- **The API has one list of operations** (`api-operations.ts`). Routes, the OpenAPI description and the MCP tools all
  come from it, and each calls the same functions as the pages. A key's person has their role looked up on every call.
- **The product's name** stays out of the database and the demo format. See [brand.md](brand.md).

## Live editing

`apps/collab` is a small [Hocuspocus](https://tiptap.dev/docs/hocuspocus) server. The web app starts it as a
process of its own when the first editor opens (`apps/web/live.cjs`) and passes connections to `/live` on to
it, so it needs no port, container or setting. If it stops, it is started again at the next connection.

- **Saving doesn't depend on it.** Every editor saves its own changes through the web app, which checks them.
  Without live editing people can go on working; others then see the changes later.
- **Getting in** takes a pass from the web app, signed and valid for a minute, for one person, sign-in and
  demo. The live server checks the role in the database again and refuses changes from viewers.
- **PostgreSQL tells it** about changed roles, removals, sign-outs, comments, blurred pictures and changes
  saved without it (triggers and `NOTIFY live_editing`). Once a minute it checks everyone again.
- Names come from the database, never from the page.

## Background work

Runs inside the web app, using [pg-boss](https://github.com/timgit/pg-boss) in the same database (schema
`jobs`): file clean-up every 15 minutes, deleting old visits every hour. Webhook messages wait in their own
table and are looked for every 3 seconds, so a restart loses none.

Several copies of the app can share a database and storage. Two exceptions: a running "Record with AI" lives
in the memory of the copy that started it, and people editing a demo through different copies get each other's
changes but don't see each other's names and mouse pointers.

## Starting up

The container makes no choices at build time: `docker/entrypoint.sh` reads the generated secrets, applies new
migrations and starts the server. `apps/web/client-ip.cjs` is loaded first; it finds the visitor's real
address, which the sign-in limits depend on. The server refuses to run in production without it.
