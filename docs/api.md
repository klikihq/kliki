# API

| What                          | For                                                  |
| ----------------------------- | ---------------------------------------------------- |
| [REST API](#rest-api)         | Making and changing demos from your own programs     |
| [MCP server](#mcp-server)     | The same, for AI assistants such as Claude           |
| [Embedding](#embedding)       | Showing a demo on your website                       |
| [Webhooks](webhooks.md)       | Hearing about views and form answers in another tool |
| [Demo files](demo-format.md)  | Reading and writing exported demos                   |
| [Health check](#health-check) | Monitoring                                           |
| [Recorder](#recorder)         | How the browser extension talks to the server        |

Other addresses under `/api` belong to the app's own pages. They need a signed-in browser and can change in any
version.

## Keys

Editors, admins and owners make keys under **your account menu → API and AI assistants**. A key:

- belongs to one workspace and does only what you ticked
- acts for you, and never can do more than you. If your role shrinks, so does the key's; if you leave, it stops
- is shown once. The server keeps only a fingerprint (SHA-256)
- stops after the time you chose, or at once when you or an admin removes it

| Permission      | Allows                                                               |
| --------------- | -------------------------------------------------------------------- |
| `demos:read`    | Reading and checking demos                                           |
| `demos:write`   | Uploading pictures, making and changing drafts                       |
| `demos:publish` | Publishing and taking offline                                        |
| `demos:delete`  | Moving whole demos to the trash, where people can restore them       |
| `results:read`  | Totals: views, finishes, answers                                     |
| `leads:read`    | Names, addresses and answers of visitors. Give it only where needed. |

## REST API

Send the key as `Authorization: Bearer kliki_…` to `/api/v1`. JSON in, JSON out.

```bash
curl https://demos.example.com/api/v1/demos -H "Authorization: Bearer $KLIKI_KEY"

# A picture, then a demo with it
curl https://demos.example.com/api/v1/images -H "Authorization: Bearer $KLIKI_KEY" \
  -H "Content-Type: image/png" --data-binary @orders.png
```

Every address with its fields is in `/api/v1/openapi.json` on your server (OpenAPI 3.1, no key needed) and in the app
on the page with the keys. People who have the demo open see changes at once. Publishing is always a call of its own.

Errors are `{"error": {"code": "…", "message": "…"}}` with a fitting status: `401` key missing, wrong or expired, `403`
not allowed, `404` not found, `422` something doesn't fit, `429` more than 300 requests a minute.

## MCP server

`/api/mcp` speaks the [Model Context Protocol](https://modelcontextprotocol.io) over HTTP, with the same keys and the
same rules. In Claude Code:

```bash
claude mcp add --transport http kliki https://demos.example.com/api/mcp \
  --header "Authorization: Bearer YOUR_KEY"
```

An assistant sees only the tools its key allows. Leave out `demos:publish` and `demos:delete` if it shouldn't do that
without you. Texts from visitors (`leads:read`) can contain instructions meant to mislead it.

**Not supported:** signing in through the browser (OAuth). Programs that only connect that way can't use it yet.

## Embedding

**Share** in the editor gives you the code. By hand:

```html
<script src="https://demos.example.com/embed.js" async></script>

<!-- In the page -->
<div data-demo-inline="https://demos.example.com/embed/ID"></div>

<!-- Opens over the page when clicked -->
<button data-demo-popup="https://demos.example.com/embed/ID">See how it works</button>

<!-- A button in the corner of the page -->
<div data-demo-button="https://demos.example.com/embed/ID" data-label="Watch the demo"></div>
```

| Attribute                       | On             | Does                                 |
| ------------------------------- | -------------- | ------------------------------------ |
| `data-title`                    | inline, pop-up | Name of the demo for screen readers  |
| `data-label`                    | corner button  | Its text. Otherwise "Watch the demo" |
| `data-color`, `data-text-color` | corner button  | Its colours, as in CSS               |

The script finds elements that are there when the page has loaded; ones added later are not picked up. It only
opens demos from the server it came from, and sets the height by itself.

Without the script, use an ordinary frame with a fixed height:

```html
<iframe
  src="https://demos.example.com/embed/ID"
  width="100%"
  height="600"
  title="Product tour"
></iframe>
```

Add `?via=CODE` from a [tracked link](guide.md) to see in Results who came through that place. An admin can
limit which sites may embed under **Settings → Embedding**.

## Health check

`GET /api/health` answers `200 {"ok":true}`, or `503 {"ok":false}` when the database can't be reached. No
sign-in needed.

## Recorder

Used by the browser extension; described so you can check what it does or build another recorder. It may
change before 1.0. The exact shapes are in `packages/schema/src/recording.ts` (MIT).

A recorder gets a token that belongs to one person and **can only make new demos**. It can't read or change
existing ones. Send it as `Authorization: Bearer …`. People see and disconnect their recorders under
**Recorder** in the app.

**Connecting** needs a Chrome or Edge extension's own return address, so other programs can't connect yet:

1. Make a random `verifier` and `state`. Open `/connect/recorder` with `redirect`, `challenge` (base64url SHA-256 of
   the verifier), `state` and `name`.
2. The person approves. The page returns to `redirect` with a one-time code, valid for 5 minutes.
3. Swap it: `POST /api/recorder/token` with `{ "code", "verifier" }` answers `{ "token" }`.

**Recording:**

| Request                                   | Body                                                   | Answer                                                   |
| ----------------------------------------- | ------------------------------------------------------ | -------------------------------------------------------- |
| `GET /api/recorder/me`                    |                                                        | `{ "name", "workspaces" }`: where this person may record |
| `POST /api/recorder/recordings`           | `{ "id", "workspaceId", "title" }`                     | Which steps have already arrived                         |
| `POST /api/recorder/recordings/ID/steps`  | One step, see below                                    | `204`                                                    |
| `POST …/ID/files/check`                   | `{ "hashes": [] }` (SHA-256)                           | `{ "missing" }`: which files of saved pages to send      |
| `POST …/ID/files`                         | One picture or font, at most 8 MB                      | `{ "stored" }`: its SHA-256, or `null` if it isn't one   |
| `POST …/ID/steps/STEP/page`               | A saved web page: JSON packed with gzip, at most 20 MB | `204`. Send the step first                               |
| `POST /api/recorder/recordings/ID/finish` | `{ "steps": 10 }`                                      | `{ "url" }` of the new draft                             |
| `DELETE /api/recorder/recordings/ID`      |                                                        | `204`: thrown away                                       |
| `DELETE /api/recorder/session`            |                                                        | `204`: this recorder is disconnected                     |

You choose the recording's and steps' `id` (UUIDs), so sending something twice stores it once. A step's body
is a 4-byte big-endian length, that many bytes of JSON (at most 16 KB), then the picture (PNG, JPEG or WebP,
at most 20 MB). Unfinished recordings are deleted after 7 days.

**Errors** are `{ "error": "code" }`: `401 signed_out`, `403 forbidden`, `404 not_found`, `409` for a
recording that is finished or misses steps, `413 too_large`, `422 invalid` or `image_…`, and
`429 rate_limited` (over 600 requests a minute).
