// Checks that every package has the same version and that CHANGELOG.md describes it.
//
//   node scripts/check-release.mjs            check
//   node scripts/check-release.mjs v0.1.0     also check that this tag fits
//   node scripts/check-release.mjs --notes    print the changelog's part for this version
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => readFileSync(join(root, file), 'utf8');
const { version } = JSON.parse(read('package.json'));
const problems = [];

if (!/^\d+\.\d+\.\d+(-[0-9a-z.]+)?$/.test(version ?? ''))
  problems.push(`package.json: "${version}" isn't a semantic version`);

const folders = ['packages', 'apps'].flatMap((parent) =>
  readdirSync(join(root, parent)).map((name) => `${parent}/${name}`),
);
for (const folder of [...folders, 'e2e']) {
  const file = `${folder}/package.json`;
  if (!existsSync(join(root, file))) continue;
  const found = JSON.parse(read(file)).version;
  if (found !== version) problems.push(`${file}: version ${found}, expected ${version}`);
}

// install.sh fetches this file from the release, so it must name that release's images.
const compose = read('docker/release/docker-compose.yml');
for (const name of ['web', 'browser'])
  if (!compose.includes(`image: ghcr.io/klikihq/kliki/${name}:${version}\n`))
    problems.push(`docker/release/docker-compose.yml: the ${name} image isn't version ${version}`);

const lines = read('CHANGELOG.md').split('\n');
const start = lines.findIndex((line) => line.startsWith(`## ${version} `));
const after = lines.findIndex((line, i) => i > start && line.startsWith('## '));
const notes = lines
  .slice(start + 1, after === -1 ? undefined : after)
  .join('\n')
  .trim();
if (start === -1 || !notes) problems.push(`CHANGELOG.md: nothing under "## ${version} "`);

const argument = process.argv[2];
if (argument?.startsWith('v') && argument !== `v${version}`)
  problems.push(`Tag ${argument} doesn't fit version ${version}`);

if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(argument === '--notes' ? notes : `Version ${version} is consistent.`);
