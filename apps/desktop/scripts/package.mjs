// Makes the installers for this computer's system in dist/release/.
//
//   node scripts/package.mjs          every installer for this system
//   node scripts/package.mjs --dir    only the program, not packed
//
// Needs the listener (build:native) and dist/ (build) first. With DESKTOP_SIGNED=true it refuses to
// make anything unsigned; README.md lists what signing needs.
import { build } from 'electron-builder';
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brand } from '../../../packages/brand/src/brand.ts';

const app = join(dirname(fileURLToPath(import.meta.url)), '..');
const signed = process.env.DESKTOP_SIGNED === 'true';
const listener = process.platform === 'win32' ? 'listener.exe' : 'listener';
if (!existsSync(join(app, 'dist', listener)))
  throw new Error('The listener is missing. Run: pnpm --filter @kliki/desktop build:native');
rmSync(join(app, 'dist/release'), { recursive: true, force: true });

const [owner, repo] = new URL(brand.releases).pathname.split('/').filter(Boolean);
const icon = join(app, '../../packages/brand/assets/app-icon-1024.png');
const targets = {
  darwin: { mac: ['dmg', 'zip'], arm64: true, x64: true },
  win32: { win: ['nsis'], x64: true },
  linux: { linux: ['AppImage'], x64: true },
}[process.platform];

await build({
  projectDir: app,
  publish: 'never',
  dir: process.argv.includes('--dir'),
  ...targets,
  config: {
    appId: brand.desktopId,
    productName: `${brand.name} Recorder`,
    copyright: `${brand.name} contributors, AGPL-3.0-only`,
    artifactName: 'desktop-recorder-${version}-${os}-${arch}.${ext}',
    directories: { output: 'dist/release' },
    // Everything the program needs is bundled into these.
    files: ['dist/main.cjs', 'dist/preload.cjs', 'dist/pages/**', '!node_modules'],
    extraResources: [
      { from: `dist/${listener}`, to: listener },
      { from: '../../LICENSE', to: 'LICENSE.txt' },
      { from: '../../THIRD_PARTY_LICENSES.md', to: 'THIRD_PARTY_LICENSES.md' },
    ],
    npmRebuild: false,
    forceCodeSigning: signed,
    // Where signed programs look for updates.
    publish: { provider: 'github', owner, repo },
    electronFuses: {
      runAsNode: false,
      enableNodeOptionsEnvironmentVariable: false,
      enableNodeCliInspectArguments: false,
      enableEmbeddedAsarIntegrityValidation: true,
      onlyLoadAppFromAsar: true,
      grantFileProtocolExtraPrivileges: false,
      resetAdHocDarwinSignature: true,
    },
    mac: {
      icon,
      category: 'public.app-category.productivity',
      minimumSystemVersion: '12.0',
      // Macs with Apple's processors start nothing without a signature. This one names nobody.
      ...(signed ? { notarize: true } : { identity: '-', hardenedRuntime: false }),
      entitlements: join(app, 'native/mac.entitlements'),
      entitlementsInherit: join(app, 'native/mac.entitlements'),
      extendInfo: {
        NSMicrophoneUsageDescription: 'To record your voice with a video, if you switch that on.',
      },
    },
    win: { icon },
    nsis: { oneClick: false, perMachine: false, allowToChangeInstallationDirectory: true },
    linux: { icon, category: 'Office', executableName: `${brand.name.toLowerCase()}-recorder` },
  },
});
console.log(readdirSync(join(app, 'dist/release')).join('\n'));
