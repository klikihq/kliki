# Changelog

Versions follow [Semantic Versioning](https://semver.org). Until 1.0, a new middle number can bring changes
you have to act on; they are marked **Action needed**.

## Unreleased

Nothing yet.

## 0.1.0 (2026-12-24)

The first release.

- Demos from screenshots: hotspots, captions, blur that changes the stored picture, end screen, themes,
  versions, undo.
- Browser recorder for Chrome and Edge. It never records what you type.
- "Record with AI" (experimental): describe a demo, approve the plan and watch a browser record it. Choose
  from several AI providers or your own server, with monthly limits. Hidden until an AI is connected.
- Publishing as a link, an embed or one offline HTML file, with password, end date and approved emails.
- Results, tracked links, forms and leads, signed webhooks, and a question to viewers before anything is
  stored.
- Workspaces with roles and invites.
- Docker Compose setup, backup and restore commands, and images for amd64 and arm64.

Known limits: one person at a time per demo, no real AI provider measured on the ten test descriptions, and
real S3, email and Google sign-in were tested with stand-ins only.
