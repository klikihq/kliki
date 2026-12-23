/**
 * Builds every logo file from src/brand.ts.
 * Run: pnpm --filter @kliki/brand assets
 *
 * Writes packages/brand/assets/* and the web app's favicon files.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { brand, iconMonoSvg, iconSvg, wordmarkSvg } from '../src/brand';

const here = dirname(fileURLToPath(import.meta.url));
const assets = join(here, '..', 'assets');
const webApp = join(here, '..', '..', '..', 'apps', 'web', 'src', 'app');
mkdirSync(join(assets, 'extension'), { recursive: true });
mkdirSync(webApp, { recursive: true });

const { ink, accent, paper } = brand.colors;

const svgFiles: Record<string, string> = {
  'logo.svg': wordmarkSvg({ ink, accent }),
  'logo-on-dark.svg': wordmarkSvg({ ink: paper, accent }),
  'logo-black.svg': wordmarkSvg({ ink, accent: ink }),
  'logo-white.svg': wordmarkSvg({ ink: paper, accent: paper }),
  'icon.svg': iconSvg(),
  'icon-small.svg': iconSvg({ small: true }),
  'icon-black.svg': iconMonoSvg(ink),
  'icon-white.svg': iconMonoSvg(paper),
  'icon-small-black.svg': iconMonoSvg(ink, { small: true }),
  'icon-small-white.svg': iconMonoSvg(paper, { small: true }),
};

for (const [name, body] of Object.entries(svgFiles)) writeFileSync(join(assets, name), body);

const png = (svg: string, size: number, out: string) =>
  sharp(Buffer.from(svg), { density: Math.max(72, (72 * size) / 32) })
    .resize(size, size)
    .png({ compressionLevel: 9 })
    .toFile(out);

const large = iconSvg();
const small = iconSvg({ small: true });

await Promise.all([
  // App icons (desktop recorder, PWA, social).
  png(large, 1024, join(assets, 'app-icon-1024.png')),
  png(large, 512, join(assets, 'app-icon-512.png')),
  png(large, 180, join(assets, 'apple-touch-icon.png')),
  // Browser extension icons. 16 and 32 use the heavier small drawing.
  png(small, 16, join(assets, 'extension', 'icon-16.png')),
  png(small, 32, join(assets, 'extension', 'icon-32.png')),
  png(large, 48, join(assets, 'extension', 'icon-48.png')),
  png(large, 128, join(assets, 'extension', 'icon-128.png')),
  // Web app: Next.js picks these up by file name.
  png(large, 180, join(webApp, 'apple-icon.png')),
]);
writeFileSync(join(webApp, 'icon.svg'), small);

console.log(`Built ${Object.keys(svgFiles).length} SVG and 8 PNG files for ${brand.name}.`);
