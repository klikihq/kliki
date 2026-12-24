# Desktop recorder

An Electron program that records any program on the computer and uploads it like the browser recorder does.
How to use it: [docs/desktop.md](../../docs/desktop.md).

| Folder       | What                                                                                                              |
| ------------ | ----------------------------------------------------------------------------------------------------------------- |
| `native`     | The listeners: where the mouse was pressed, what stands there, which windows are open                             |
| `src/main`   | Windows, recordings on disk, connecting, uploading. Everything a page asks is checked in `src/shared/ipc.ts`      |
| `src/pages`  | The pages, sandboxed: main window, control, area, outline, and the hidden one that keeps the screen's last second |
| `src/shared` | Used by both; no Electron in it                                                                                   |

## Work on it

```sh
pnpm install
cd apps/desktop
node node_modules/electron/install.js   # downloads Electron, once
pnpm build:native                       # needs Xcode's tools, Windows' own .NET 4, or gcc with libx11-dev and libxi-dev
pnpm start
pnpm test                               # unit tests
```

`pnpm test:app` records real programs and **moves the mouse**, so leave it to GitHub or, on Linux, run
`scripts/test-app.sh`, which has a screen of its own. It needs `pnpm build:native --tests` and `pnpm build`.

## Installers

`pnpm package` puts them in `dist/release`. The release workflow makes them on GitHub's machines. They are signed
when the repository has these secrets, and only signed ones update themselves:

- macOS: `MAC_CERTIFICATE` (Developer ID Application, `.p12` in base64), `MAC_CERTIFICATE_PASSWORD`, `APPLE_ID`,
  `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`
- Windows: `WINDOWS_CERTIFICATE` (`.pfx` in base64), `WINDOWS_CERTIFICATE_PASSWORD`
