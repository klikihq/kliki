<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="packages/brand/assets/logo-on-dark.svg">
    <img src="packages/brand/assets/logo.svg" alt="Kliki" width="200">
  </picture>
</p>

<p align="center"><strong>Click by click, they get it.</strong><br>Open-source interactive product demos.</p>

---

Record your product, get a clickable step-by-step demo, share it, and see who finished it. Kliki runs on
your own server and works without any paid account.

![The editor: a list of steps on the left, a screenshot with a hotspot in the middle, caption and hotspot settings on the right](docs/images/editor.png)

<sub>The editor, with a demo of a made-up product.</sub>

**Kliki is at version 0.2.** It is young: keep [backups](docs/backup.md), and expect changes
between versions, listed in the [changelog](CHANGELOG.md).

## Start in two minutes

You need [Docker](https://docs.docker.com/get-started/get-docker/). On macOS, Linux, or Windows inside WSL:

```sh
curl -fsSL https://kliki.in/install.sh | bash
```

Then open <http://localhost:3000> and create the administrator. The same command updates Kliki later and keeps
your settings and data. To put it on the internet for others, or to run it from a copy of this repository, see
[self-hosting](docs/self-hosting.md).

## What works today

- **Record** with a [Chrome and Edge extension](docs/extension.md). What you type is never recorded.
- **Save the web pages themselves** instead of pictures: change names and numbers, hide parts, find and replace
  across the demo, and link pages so viewers can explore. [How close the copies are](docs/web-pages.md).
- **Record any program** on macOS and Windows with the [desktop recorder](docs/desktop.md). New; its installers
  aren't signed yet.
- **Describe a demo in words** and [watch a browser record it](docs/prompt-recording.md). Experimental;
  needs your own AI key, and is hidden without one.
- **Film**: record the screen, camera and microphone in the browser, or upload a video, and cut it into clips
  and pictures. A neutral phone frame goes around upright pictures.
- **Upload screenshots** and [edit](docs/guide.md): hotspots, captions, blur, forms, personal details,
  themes, versions.
- **Tell a story**: branches with a map, chapters, voiceover with captions, translations, and comments for
  your team.
- **Show several demos together**: a showcase page, a searchable demo hub inside your own app, or a page that
  asks a few questions and shows the demos that fit.
- **Share** a link, with a password, end date or approved email addresses if you like. Embed it on your
  site.
- **Make a product video** of it: moving windows, close-ups, large words, music and a voice. By hand, or tell AI what
  you want. In every shape for social media, or on a page of its own with a link.
- **Download** it as one HTML file that works offline, a video (MP4), a GIF, a PDF, or a course package for
  learning systems (SCORM 1.2 and 2004).
- **See** [who watched and where they stopped](docs/analytics.md), collect leads, and send them on to
  [Slack, Google Sheets, HubSpot, WhatsApp or any tool](docs/webhooks.md) with webhooks.
- **Keep many demos in order** with folders, tags, search, an archive and a trash.
- **Write with AI**: captions from the pictures, corrections, translations and chapters. You approve every change.
  Needs your own AI key.
- **Voiceover from text** in every language of a demo, with captions that follow the voice. People can lend
  [their own voice](docs/voices.md), only with their consent, and take it back at any time. Needs your own ElevenLabs
  key or speech server.
- **Answer visitors' questions** with [an assistant](docs/assistant.md) that uses only the demos and facts you choose.
- **Automate** with a [REST API and an MCP server](docs/api.md) for AI assistants.
- **Work together** in workspaces with roles and invites, several people on the same demo at once: you see each
  other's changes, steps and mouse pointers.

## Roadmap

Everything planned for version 1.0 is built. What comes next depends on what people need:
[tell us](https://github.com/klikihq/kliki/issues). Known gaps:

- The installers of the desktop recorder aren't signed yet.
- Kliki speaks English only. Its texts are ready to be translated.
- Demos were tested in Chrome and Edge, and not yet enough in Safari and Firefox.

## Documentation

| For everyone                                 | For whoever runs the server            | For developers                       |
| -------------------------------------------- | -------------------------------------- | ------------------------------------ |
| [Making a demo](docs/guide.md)               | [Self-hosting](docs/self-hosting.md)   | [Contributing](CONTRIBUTING.md)      |
| [Browser recorder](docs/extension.md)        | [Configuration](docs/configuration.md) | [Architecture](docs/architecture.md) |
| [Saved web pages](docs/web-pages.md)         | [Upgrading](docs/upgrading.md)         | [Demo format](docs/demo-format.md)   |
| [Desktop recorder](docs/desktop.md)          | [Backup and restore](docs/backup.md)   | [API](docs/api.md)                   |
| [Record with AI](docs/prompt-recording.md)   |                                        |                                      |
| [Results and privacy](docs/analytics.md)     | [Security](SECURITY.md)                | [Brand and renaming](docs/brand.md)  |
| [Assistant for visitors](docs/assistant.md)  |                                        |                                      |
| [Voices](docs/voices.md)                     |                                        |                                      |
| [Webhooks and other tools](docs/webhooks.md) |                                        |                                      |

## Privacy

No telemetry. Nothing is sent anywhere unless you configure it (email, Google sign-in, S3, webhooks, AI).
What your own server stores about viewers is in [docs/analytics.md](docs/analytics.md).

## How this was built

Kliki was built with Claude Code. I decide what goes in and I'm responsible for what ships. It's a young
project, so please report anything that looks wrong, and send security issues through
[SECURITY.md](SECURITY.md).

## Licence

[AGPL-3.0](LICENSE). The player (`packages/player`), saved web pages (`packages/page`) and the demo file
schema (`packages/schema`) are [MIT](packages/player/LICENSE), so you can embed demos and read or write demo files freely.
Third-party licences: [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).
