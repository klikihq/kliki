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
  "version": 2, // format version, a whole number
  "exportedAt": "2026-12-23T10:00:00.000Z", // ISO 8601 date and time
  "demo": {/* Demo */},
  "theme": {/* Theme */},
  "images": {/* asset id -> Image */},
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
| `end.form`                 | Form or `null`   | Questions on the last screen.                                    |
| `variables`                | array            | `{ "name", "fallback" }`, up to 50. See [Variables](#variables). |

### Step

| Field        | Type              | Rules                                                           |
| ------------ | ----------------- | --------------------------------------------------------------- |
| `id`         | string            | 1 to 64 characters, unique within the demo.                     |
| `kind`       | `"image"`         | The only kind so far.                                           |
| `assetId`    | UUID              | Key into `images`. Several steps may use the same image.        |
| `caption`    | string            | Plain text, up to 1000 characters. Line breaks are kept.        |
| `hotspot`    | Hotspot or `null` | Where to click. `null`: the viewer uses the Next button.        |
| `buttonText` | string or `null`  | Text of the Next button, up to 40. `null`: the default wording. |
| `form`       | Form or `null`    | Questions shown with the step.                                  |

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

| Field   | Type                                               | Rules                                       |
| ------- | -------------------------------------------------- | ------------------------------------------- |
| `x`,`y` | number                                             | 0 to 100.                                   |
| `w`,`h` | number                                             | 0.5 to 100. `x + w` and `y + h` ≤ 100.      |
| `style` | `"pulse"`, `"ring"`, `"box"` or `null`             | `null`: the theme's style.                  |
| `side`  | `"auto"`, `"top"`, `"bottom"`, `"left"`, `"right"` | Where the caption sits next to the hotspot. |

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

### Links

Links must be `https://`. While developing, `http://localhost`, `http://127.0.0.1` and
`http://[::1]` are also accepted; a production server refuses them when publishing. Links with a
user name or password in them are refused.

## Versions and migrations

`version` changes whenever the shape above changes, even by one field. Version 2 is the
current one.

- A reader upgrades an older file one version at a time, using the migrations in
  `packages/schema/src/demo-file.ts`, then checks it against the current rules.
- A file with a newer version than the reader knows is refused with a message saying so. It is
  never half-read.
- A new version always comes with a migration from the one before, and this page lists what changed.

### Changes

- **2** (December 2026): added `form` on steps, `end.form` and `variables`. A version 1 file has none
  of them.
- **1** (December 2026): first version.

## Importing safely

Importing treats the file as data. The importer:

1. finds the `demo-file` block with a text search and reads it with `JSON.parse`. Nothing in the
   file is run, and the rest of the page is ignored;
2. upgrades and checks it against the rules above, refusing anything that doesn't match;
3. decodes each image and checks its real type and size, then re-encodes it, so only clean pixels
   are kept;
4. creates a new draft demo in the chosen workspace, with new ids for the demo and its images.
   Nothing already there is changed.

Files of up to 150 MB can be imported.

## Playing safely

The exported page carries a strict Content Security Policy in a `<meta>` tag:

```
default-src 'none'; img-src data:; style-src 'sha256-…'; script-src 'sha256-…';
base-uri 'none'; form-action 'none'
```

Only the player that came with the file can run, it can load nothing from the network, and it shows
text as text, never as HTML. If you change the player's script or styles by hand, the hashes stop
matching and it won't start.

The player shows `demo-player-data`, and importing reads `demo-file`. Editing one by hand doesn't
change the other, so to change a demo, import it, edit it and export it again.
