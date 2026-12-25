// Checks every third-party package's licence and writes THIRD_PARTY_LICENSES.md.
//
//   node scripts/licenses.mjs           write the file
//   node scripts/licenses.mjs --check   fail if a licence is not allowed, or if a package or licence
//                                       isn't in the file. Other versions are fine: Dependabot
//                                       can't update the file
//
// The project is AGPL-3.0. Only licences that can be combined with it are allowed.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outFile = join(root, 'THIRD_PARTY_LICENSES.md');
const check = process.argv.includes('--check');

/** Licences that can be combined with AGPL-3.0. */
const ALLOWED = new Set([
  '0BSD',
  'Apache-2.0',
  'BlueOak-1.0.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'CC-BY-4.0', // data only (browser support tables)
  'CC0-1.0',
  'ISC',
  'LGPL-3.0-or-later', // libvips inside sharp, loaded as a separate shared library
  'MIT',
  'MIT-0',
  'MPL-2.0',
  'OFL-1.1', // the interface's font, served as its own file
  'Python-2.0',
  'Unlicense',
]);

/**
 * Reviewed one by one. Each must stay out of the built app; the check below
 * confirms that whenever a build is present.
 */
const DEV_ONLY_EXCEPTIONS = {
  elkjs: 'EPL-2.0. Part of Prisma Studio inside the Prisma CLI, used during development only.',
  'truncate-utf8-bytes':
    'WTFPL. Part of electron-builder, which makes the desktop installers but is not in them.',
};

/** Native packages differ per computer; list them once under a neutral name. */
function neutralName(name) {
  return name.replace(
    /([-/])(darwin|linux|linuxmusl|win32|freebsd|android|openbsd|sunos|aix|netbsd|wasm32|openharmony)(-(arm64|x64|arm|ia32|ppc64|s390x|riscv64|loong64|wasm|universal|mips64el))?(-(gnu|musl|msvc|gnueabihf|musleabihf|eabi))?$/,
    '$1<platform>',
  );
}

/** Installed only on some systems, so listed from here rather than found. */
const OS_ONLY = [
  {
    name: 'fsevents',
    license: 'MIT',
    versions: new Set(['2.3.3']),
    homepage: 'https://github.com/fsevents/fsevents',
  },
];

/** Packages that write out the licence's name instead of its short one. */
const SAME = { 'SIL OPEN FONT LICENSE': 'OFL-1.1' };

function allowed(expression) {
  if (ALLOWED.has(expression)) return true;
  const plain = expression.replace(/[()]/g, '').trim();
  if (/ OR /i.test(plain)) return plain.split(/ OR /i).some((part) => allowed(part.trim()));
  if (/ AND /i.test(plain) || / and /.test(plain))
    return plain.split(/ AND | and /i).every((part) => allowed(part.trim()));
  return false;
}

function list(kind) {
  const json = execFileSync('pnpm', ['licenses', 'list', '--json', kind], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  const byName = new Map();
  for (const [written, packages] of Object.entries(JSON.parse(json))) {
    const license = SAME[written] ?? written;
    for (const pkg of packages) {
      if (pkg.name.startsWith('@kliki/') || OS_ONLY.some((o) => o.name === pkg.name)) continue;
      const name = neutralName(pkg.name);
      const entry = byName.get(name) ?? {
        name,
        license,
        licenses: new Set([license]),
        versions: new Set(),
        homepage: pkg.homepage ?? '',
      };
      // Two versions can have different licences; both have to be allowed.
      if (!entry.licenses.has(license)) {
        entry.licenses.add(license);
        entry.license = [...entry.licenses].map((l) => (/ /.test(l) ? `(${l})` : l)).join(' AND ');
      }
      for (const version of pkg.versions) entry.versions.add(version);
      byName.set(name, entry);
    }
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

const runtime = [...list('--prod'), ...OS_ONLY].sort((a, b) => a.name.localeCompare(b.name));
const runtimeNames = new Set(runtime.map((p) => p.name));
const tooling = list('--dev').filter((p) => !runtimeNames.has(p.name));

const problems = [];
for (const pkg of [...runtime, ...tooling]) {
  if (allowed(pkg.license)) continue;
  if (DEV_ONLY_EXCEPTIONS[pkg.name]) continue;
  problems.push(`${pkg.name} (${pkg.license})`);
}

// Exceptions must never reach the built app.
const shipped = join(root, 'apps/web/.next/standalone/node_modules/.pnpm');
if (existsSync(shipped)) {
  const inBuild = readdirSync(shipped);
  for (const name of Object.keys(DEV_ONLY_EXCEPTIONS)) {
    const folder = name.replace('/', '+');
    if (inBuild.some((entry) => entry.startsWith(`${folder}@`)))
      problems.push(`${name} is in the built app`);
  }
}

const row = (p) =>
  `| ${p.name} | ${[...p.versions].sort().join(', ')} | ${p.license} | ${p.homepage ? `<${p.homepage}>` : ''} |`;
const table = (packages) =>
  [
    '| Package | Version | Licence | Source |',
    '| --- | --- | --- | --- |',
    ...packages.map(row),
  ].join('\n');

const markdown = `# Third-party licences

Generated by \`node scripts/licenses.mjs\`. Do not edit by hand.

This project is licensed under AGPL-3.0-only (the \`@kliki/schema\` package under MIT).
Every package below was checked against a list of licences that can be combined with it.

Native packages built for one kind of computer are listed once, as \`<platform>\`.
fsevents is only installed on macOS.

## Used by the running app (${runtime.length})

${table(runtime)}

## Used only to build, test and develop (${tooling.length})

These are not part of the built app or the Docker image.

${table(tooling)}

## Reviewed exceptions

${Object.entries(DEV_ONLY_EXCEPTIONS)
  .map(([name, why]) => `- **${name}**: ${why}`)
  .join('\n')}
`;

if (problems.length) {
  console.error(`Licences that need review:\n  ${problems.join('\n  ')}`);
  process.exit(1);
}

if (check) {
  const current = existsSync(outFile) ? readFileSync(outFile, 'utf8') : '';
  const withoutVersions = (text) => text.replace(/^(\| [^|]+ \|)[^|]+\|/gm, '$1');
  if (withoutVersions(current) !== withoutVersions(markdown)) {
    console.error('THIRD_PARTY_LICENSES.md is out of date. Run: pnpm run licenses');
    process.exit(1);
  }
  if (current !== markdown)
    console.log('Some versions changed. Before a release, run: pnpm run licenses');
  console.log(`Licences OK (${runtime.length} runtime, ${tooling.length} tooling).`);
} else {
  writeFileSync(outFile, markdown);
  console.log(
    `Wrote THIRD_PARTY_LICENSES.md (${runtime.length} runtime, ${tooling.length} tooling).`,
  );
}
