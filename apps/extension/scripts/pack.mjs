// Packs the built extension into .output/recorder.zip for people to download from their server.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipSync } from 'fflate';

const out = fileURLToPath(new URL('../.output', import.meta.url));
const folder = join(out, 'recorder');
const files = {};
for (const entry of readdirSync(folder, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile()) continue;
  const path = join(entry.parentPath, entry.name);
  // A fixed date, so the same code always gives the same file.
  files[`recorder/${relative(folder, path)}`] = [
    readFileSync(path),
    { mtime: new Date('2026-01-01T00:00:00Z') },
  ];
}
writeFileSync(join(out, 'recorder.zip'), zipSync(files));
