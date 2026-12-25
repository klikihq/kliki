# API

**There is no general API yet**: no API keys, and no way to create or change demos from your own programs.
It is on the roadmap. These parts are meant for use from outside today:

| What                          | For                                                  |
| ----------------------------- | ---------------------------------------------------- |
| [Embedding](#embedding)       | Showing a demo on your website                       |
| [Webhooks](webhooks.md)       | Hearing about views and form answers in another tool |
| [Demo files](demo-format.md)  | Reading and writing exported demos                   |
| [Health check](#health-check) | Monitoring                                           |
| [Recorder](#recorder)         | How the browser extension talks to the server        |

Every other address under `/api` belongs to the app's own pages. They need a signed-in browser and can change
in any version.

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
