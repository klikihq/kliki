# Demo file format

This page describes the file you get from **Share → Download HTML**. It is public and stable, so
other tools can read or write demo files. The code that defines it is in `packages/schema`, which is
MIT licensed. If this page and the code ever disagree, the code is right; please report it.

## The file

An exported demo is a single HTML page. Open it in any modern browser and it plays with no network
access: the player, its styles and every image are inside the file.

The page holds two blocks of JSON:

```html
<script type="application/json" id="demo-file">
  { …the demo… }
</script>
<script type="application/json" id="demo-player-data">
  { …what the player shows… }
</script>
```

- **`demo-file`** is the demo itself. Importing reads only this block. It is described below.
- **`demo-player-data`** is derived from `demo-file` for the player and can change between releases
  without notice. Don't rely on it; it is not part of the format.

In both blocks, `<`, `>`, `&`, U+2028 and U+2029 are written as `\u` escapes, so the JSON can never
close the `<script>` element early. A normal JSON parser reads it unchanged.

## `demo-file`

```jsonc
{
  "kind": "interactive-demo", // always this value
  "version": 5, // format version, a whole number
  "exportedAt": "2026-12-23T10:00:00.000Z", // ISO 8601 date and time
  "demo": {/* Demo */},
  "theme": {/* Theme */},
  "images": {/* asset id -> Image */},
  "audio": {/* asset id -> Audio */},
  "videos": {/* asset id -> Video */},
  "pages": {/* asset id -> Page */},
  "pageFiles": {/* SHA-256 -> Page file */},
}
```

### Demo

| Field                      | Type             | Rules                                                            |
| -------------------------- | ---------------- | ---------------------------------------------------------------- |
| `title`                    | string           | Up to 120 characters.                                            |
| `steps`                    | array of Step    | In playing order. Up to 300.                                     |
| `end.message`              | string           | Shown on the last screen. Up to 500.                             |
| `end.button`               | object or `null` | `{ "text", "url" }`; `null` means no button.                     |
| `end.button.text`          | string           | 1 to 40 characters.                                              |
| `end.button.url`           | string           | See [Links](#links). Up to 2000 characters.                      |
| `settings.autoplay`        | boolean          | Move on to the next step by itself.                              |
| `settings.autoplaySeconds` | whole number     | 2 to 30.                                                         |
| `settings.frame`           | string           | `"none"` or `"phone"`: what is drawn around upright images.      |
| `end.form`                 | Form or `null`   | Questions on the last screen.                                    |
| `variables`                | array            | `{ "name", "fallback" }`, up to 50. See [Variables](#variables). |

### Step

| Field        | Type              | Rules                                                                      |
| ------------ | ----------------- | -------------------------------------------------------------------------- |
| `id`         | string            | 1 to 64 characters, unique within the demo.                                |
| `kind`       | string            | `"image"` or `"chapter"` (a title screen).                                 |
| `assetId`    | UUID or `null`    | Key into `images`. `null` only for chapters and steps with a `page`.       |
| `page`       | object or `null`  | A saved web page, shown instead of the image. See [Web pages](#web-pages). |
| `heading`    | string            | A chapter's title, up to 120 characters.                                   |
| `next`       | Target or `null`  | Where the next button and the hotspot lead. `null`: the step below.        |
| `choices`    | array             | Up to 6 of `{ "id", "text", "target" }`, instead of the next button.       |
| `voice`      | object or `null`  | What is heard with the step. See [Audio](#audio).                          |
| `video`      | object or `null`  | A clip that plays before the image shows. See [Video](#video).             |
| `caption`    | string            | Plain text, up to 1000 characters. Line breaks are kept.                   |
| `hotspot`    | Hotspot or `null` | Where to click. `null`: the viewer uses the Next button.                   |
| `buttonText` | string or `null`  | Text of the Next button, up to 40. `null`: the default wording.            |
| `form`       | Form or `null`    | Questions shown with the step.                                             |

### Target

Where a button leads. One of:

- `{ "to": "step", "step": "<step id>" }`
- `{ "to": "end" }`: the end screen
- `{ "to": "demo", "demo": "<public id>" }`: another demo on the same server. In an exported page it plays as
  the end screen. An importer can't know the other demo, so it empties the id and the editor asks for a new one.
- `{ "to": "url", "url": "https://…" }`: see [Links](#links)

### Translations

`language` is the code of the original language, such as `"en"`. `translations` is an array of
`{ "lang", "texts" }`, one per language, up to 20. `texts` maps the name of a text to
`{ "text", "from" }`. `from` is a fingerprint of the original it was made from, to notice changes later.

Names: `title`, `s.<step>.heading`, `.caption`, `.button`, `.voice`, `.video`, `s.<step>.c.<choice>`,
`s.<step>.f.title`, `.f.submit`, `.f.<field>`, `.f.<field>.<option number from 0>`, the same with `end.` for
the end screen (`end.message`, `end.button`, `end.f.…`), and `ui.next`, `ui.back`, `ui.restart`, `ui.endTitle`,
`ui.send`, `ui.skip` for the player's own buttons. A missing one is shown in the original language.

### Form

| Field               | Type                                                    | Rules                                                    |
| ------------------- | ------------------------------------------------------- | -------------------------------------------------------- |
| `title`             | string                                                  | Up to 120. May be empty.                                 |
| `submitText`        | string or `null`                                        | Text of the send button, up to 40.                       |
| `required`          | boolean                                                 | The viewer can't go on without sending it.               |
| `fields`            | array                                                   | Up to 10 questions.                                      |
| `fields[].id`       | string                                                  | 1 to 64 characters, unique within the form.              |
| `fields[].type`     | `"text"`, `"email"`, `"phone"`, `"choice"`, `"consent"` |                                                          |
| `fields[].label`    | string                                                  | The question, up to 300.                                 |
| `fields[].required` | boolean                                                 |                                                          |
| `fields[].options`  | array of strings                                        | For `choice`: up to 20, each up to 100. Otherwise empty. |
| `fields[].variable` | string or `null`                                        | The answer becomes the value of this variable.           |

The page of a downloaded file doesn't show forms, because it has nowhere to send answers. They are
kept in `demo-file`, so importing brings them back.

### Variables

Captions, button texts, the end message and form titles may contain `{{name}}`. A name starts with a
small letter and has up to 40 small letters, digits and `_`. The value comes from the tracked link or
an earlier form; otherwise the `fallback` (up to 200 characters) is shown. Values are always text.

### Hotspot

Positions are percentages of the image, measured from its top-left corner, so they stay right at
any display size.

| Field   | Type                                                  | Rules                                       |
| ------- | ----------------------------------------------------- | ------------------------------------------- |
| `x`,`y` | number                                                | 0 to 100.                                   |
| `w`,`h` | number                                                | 0.5 to 100. `x + w` and `y + h` ≤ 100.      |
| `style` | `"pulse"`, `"ring"`, `"box"`, `"spotlight"` or `null` | `null`: the theme's style.                  |
| `side`  | `"auto"`, `"top"`, `"bottom"`, `"left"`, `"right"`    | Where the caption sits next to the hotspot. |

A `spotlight` shows a part without being clickable: the rest of the picture is dimmed, and the viewer goes on with
the Next button.

### Theme

| Field          | Type                                         | Rules                              |
| -------------- | -------------------------------------------- | ---------------------------------- |
| `color`        | string                                       | `#rrggbb`.                         |
| `font`         | `"system"`, `"serif"`, `"rounded"`, `"mono"` | System fonts only; no downloads.   |
| `radius`       | whole number                                 | Corner radius in pixels, 0–24.     |
| `hotspotStyle` | `"pulse"`, `"ring"`, `"box"`                 | Default hotspot style.             |
| `logo`         | Image or `null`                              | Shown in the corner of the player. |

When a file is imported, the demo takes the theme of the workspace it is imported into, not the one
in the file.

### Image

| Field    | Type                                          | Rules                             |
| -------- | --------------------------------------------- | --------------------------------- |
| `type`   | `"image/png"`, `"image/jpeg"`, `"image/webp"` | SVG is never allowed.             |
| `width`  | whole number                                  | Pixels, 1 to 20000.               |
| `height` | whole number                                  | Pixels, 1 to 20000.               |
| `data`   | string                                        | Base64, without a `data:` prefix. |

Every `assetId` used by a step must be in `images`. Exports use images at most 2400 pixels wide.

### Audio

`audio` maps an id to `{ "type": "audio/wav", "seconds", "data" }`, with `data` in base64. Always 16-bit mono
PCM at up to 24,000 samples per second, at most 2 minutes.

A step's `voice` is `{ "assetId", "seconds", "text", "cues", "from", "langs" }`:

- `assetId` is a key into `audio`, and `text` is what is said.
- `cues` is a list of `{ "at", "text" }`: from which second each sentence is said. Empty for recordings.
- `from` is a fingerprint of the words, if a computer spoke them. It shows whether they changed since. Otherwise `null`.
- `langs` maps a language code to `{ "assetId", "seconds", "cues", "from" }`, the same in that language. Its words are
  in `translations`.

Every `assetId` in here must be in `audio`. An entry with `"ai": true` was spoken by AI, and the sound itself says so
too, in a comment (`LIST INFO ICMT`). Programs that play demos must tell their viewers. The importer goes by the comment
or by `ai`, whichever says so.

### Video

A step's `video` is `{ "assetId", "seconds", "width", "height", "sound", "text" }`: a key into `videos`, whether it has
sound, and what is said in it. The step's image is the clip's last moment, and is required.

`videos` maps an id to `{ "type": "video/mp4", "data" }`, with `data` in base64. Always MP4 with H.264, and AAC if there
is sound, at most 5 minutes and 64 MB. An importer reads size, length and sound from the file itself, and keeps only the
picture and sound tracks.

### Web pages

A step's `page` is `{ "assetId", "edits", "links", "guide" }`:

- `assetId`: key into `pages`.
- `edits`: always empty in exports, where changes are already part of the page. An importer accepts up to 2000 of
  `{ "type": "text", "k", "n", "text" }`, `{ "type": "label", "k", "name", "text" }`,
  `{ "type": "image", "k", "assetId" }` and `{ "type": "hide", "k" }`.
- `links`: up to 200 of `{ "k", "target" }`. A click on that element leads to the [target](#target).
- `guide`: `false` means viewers explore: no hotspot is shown.

`k` is the number of an element in the page. A hotspot may have a `k` too; it then follows that element.

A page is `{ "v": 1, "width", "height", "scroll", "quirks", "root", "problems" }`. `root` is a tree of texts
(strings) and elements: `{ "k", "tag", "attrs", "children", "shadow", "frame", "svg", "top", "scroll" }`, all but
the first two optional. The types are in `packages/page/src/types.ts` (MIT). Pictures and fonts are written as
`file:` and a key of `pageFiles`, whose entries are `{ "type", "data" }` with base64 data.

### Links

Links must be `https://`. While developing, `http://localhost`, `http://127.0.0.1` and
`http://[::1]` are also accepted; a production server refuses them when publishing. Links with a
user name or password in them are refused.

## Versions and migrations

`version` changes whenever the shape above changes, even by one field. Version 7 is the
current one.

- A reader upgrades an older file one version at a time, using the migrations in
  `packages/schema/src/demo-file.ts`, then checks it against the current rules.
- A file with a newer version than the reader knows is refused with a message saying so. It is
  never half-read.
- A new version always comes with a migration from the one before, and this page lists what changed.

### Changes

- **7** (December 2026): added the hotspot style `spotlight`. A version 6 file doesn't use it.
- **6** (December 2026): added spoken text: `cues`, `from` and `langs` on `voice`, and `ai` in `audio`. A version 5 file
  has none of them.
- **5** (December 2026): added clips and frames: `video` on steps, `videos` and `settings.frame`. A version 4 file has
  none of them.
- **4** (December 2026): added saved web pages: `page` on steps, `k` on hotspots, `pages` and `pageFiles`. A
  version 3 file has none of them.
- **3** (December 2026): added chapters, `heading`, `next`, `choices` and `voice` on steps, `language`,
  `translations` and `audio`. A version 2 file has none of them.
- **2** (December 2026): added `form` on steps, `end.form` and `variables`. A version 1 file has none
  of them.
- **1** (December 2026): first version.

## Importing safely

Importing treats the file as data. The importer:

1. finds the `demo-file` block with a text search and reads it with `JSON.parse`. Nothing in the
   file is run, and the rest of the page is ignored;
2. upgrades and checks it against the rules above, refusing anything that doesn't match;
3. decodes each image and checks its real type and size, then re-encodes it, so only clean pixels
   are kept. Recordings are measured and get a new header, so only the sound is kept;
4. cleans each web page again, as if it had just been recorded, and keeps only its files that really are pictures
   or fonts;
5. creates a new draft demo in the chosen workspace, with new ids for the demo and its images.
   Nothing already there is changed.

Files of up to 150 MB can be imported.

## Playing safely

The exported page carries a strict Content Security Policy in a `<meta>` tag:

```
default-src 'none'; img-src data:; style-src 'sha256-…'; script-src 'sha256-…';
base-uri 'none'; form-action 'none'
```

With saved web pages, fonts and frames inside the file (`data:`) are allowed too. Each page is shown in a closed
frame; see [web-pages.md](web-pages.md).

Only the player that came with the file can run, it can load nothing from the network, and it shows
text as text, never as HTML. If you change the player's script or styles by hand, the hashes stop
matching and it won't start.

The player shows `demo-player-data`, and importing reads `demo-file`. Editing one by hand doesn't
change the other, so to change a demo, import it, edit it and export it again.
