# Brand and renaming

The name is waiting on a trademark check, so renaming has to be quick.

## What holds the name

| Place                                             | What to change                                                                                   |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `packages/brand/src/brand.ts`                     | `name`, `pronunciation`, `tagline`, `description`, `demoFileExtension`, colours                  |
| `packages/brand/src/brand.ts` → `wordmarkLetters` | The wordmark is drawn as strokes, not typed, so a new name needs new letter paths                |
| `README.md`, `docs/`, root `package.json` `name`  | Find and replace                                                                                 |
| Generated logo files                              | Run `pnpm --filter @kliki/brand assets`. Rewrites `packages/brand/assets/` and the web app icons |

Interface text never spells the name out. Messages use `{brand}`, filled in from `brand.ts`.
A test in `packages/i18n` fails if a translation contains the name.

The name is kept out of things that are hard to change later:

- Database tables, columns and enums use plain words (`Workspace`, `Member`, `Invite`).
- The Docker Compose project, database name and image are `demos-*`.
- Cookies, headers and storage keys don't contain it.

## Optional: the package scope

Packages are named `@kliki/*`. They're internal (never published), so users never see the scope.
To change it anyway, replace `@kliki/` across `package.json` files, imports and `next.config.ts`
`transpilePackages`, then run `pnpm install`.

## Logo: Frame

The dot of the final "i" is a hotspot inside capture brackets. When clicked, it pulses once
(`.kk-logo.play` in `apps/web/src/app/globals.css`). It stays still for people who prefer reduced motion.

| File                                                                                      | Use                                                       |
| ----------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| `assets/logo.svg`, `logo-on-dark.svg`                                                     | Wordmark, full colour                                     |
| `assets/logo-black.svg`, `logo-white.svg`                                                 | Wordmark, one colour                                      |
| `assets/icon.svg`, `icon-small.svg`                                                       | App icon; the small version has heavier strokes for 16 px |
| `assets/icon-black.svg`, `icon-white.svg`, `icon-small-black.svg`, `icon-small-white.svg` | Icon, one colour                                          |
| `assets/app-icon-1024.png`, `app-icon-512.png`, `apple-touch-icon.png`                    | App stores and home screens                               |
| `assets/extension/icon-16/32/48/128.png`                                                  | Browser extension                                         |

The other options (A–F) are kept in `docs/brand/logo-options/` for reference.
