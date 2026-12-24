// Bundles the desktop recorder into dist/. Nothing from node_modules is needed afterwards.
import { build } from 'esbuild';
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const app = join(dirname(fileURLToPath(import.meta.url)), '..');
const at = (...parts) => join(app, ...parts);
mkdirSync(at('dist/pages'), { recursive: true });

const common = {
  bundle: true,
  legalComments: 'none',
  logLevel: 'warning',
  define: { SIGNED: JSON.stringify(process.env.DESKTOP_SIGNED === 'true') },
};
await Promise.all([
  build({
    ...common,
    entryPoints: [at('src/main/main.ts')],
    outfile: at('dist/main.cjs'),
    platform: 'node',
    target: 'node24',
    format: 'cjs',
    external: ['electron'],
  }),
  build({
    ...common,
    entryPoints: [at('src/preload.ts')],
    outfile: at('dist/preload.cjs'),
    platform: 'node',
    format: 'cjs',
    external: ['electron'],
  }),
  build({
    ...common,
    entryPoints: ['home', 'control', 'capture', 'area', 'outline'].map((p) =>
      at(`src/pages/${p}.ts`),
    ),
    outdir: at('dist/pages'),
    platform: 'browser',
    target: 'chrome140',
    format: 'iife',
  }),
]);
for (const page of ['home', 'control', 'capture', 'area', 'outline'])
  writeFileSync(
    at(`dist/pages/${page}.html`),
    `<!doctype html>
<html lang="en">
  <meta charset="utf-8" />
  <title></title>
  <link rel="stylesheet" href="style.css" />
  <div id="app"${page === 'control' ? ' class="control"' : ''}></div>
  <script src="${page}.js"></script>
</html>
`,
  );
copyFileSync(at('src/pages/style.css'), at('dist/pages/style.css'));
copyFileSync(at('../../packages/brand/assets/extension/icon-128.png'), at('dist/pages/icon.png'));
