// Next.js standalone output leaves out static files and our start-up preload.
// Copy them in so `.next/standalone` runs on its own (locally and in Docker).
import { cpSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const app = join(dirname(fileURLToPath(import.meta.url)), '..');
const target = join(app, '.next/standalone/apps/web');

if (!existsSync(join(target, 'server.js'))) {
  console.error('No standalone server found. Run `next build` first.');
  process.exit(1);
}

cpSync(join(app, '.next/static'), join(target, '.next/static'), { recursive: true });
if (existsSync(join(app, 'public')))
  cpSync(join(app, 'public'), join(target, 'public'), { recursive: true });
// The packed browser recorder, for people to download from this server.
const recorder = join(app, '../extension/.output/recorder.zip');
if (existsSync(recorder)) cpSync(recorder, join(target, 'recorder.zip'));
for (const file of ['client-ip.cjs', 'live.cjs']) cpSync(join(app, file), join(target, file));
cpSync(join(app, '../collab/dist/live-server.cjs'), join(target, 'live-server.cjs'));
