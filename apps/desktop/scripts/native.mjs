// Builds the listener for this computer's system into dist/. See native/README.md.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const app = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = (name) => join(app, 'native', name);
const out = (name) => join(app, 'dist', name);
const run = (command, args) => execFileSync(command, args, { stdio: 'inherit' });
// The tests press the mouse with a program of their own.
const tests = process.argv.includes('--tests');
mkdirSync(join(app, 'dist'), { recursive: true });

if (process.platform === 'darwin') {
  // One program for both kinds of Mac.
  const parts = ['arm64', 'x86_64'].map((arch) => {
    const part = out(`listener-${arch}`);
    run('swiftc', ['-O', '-target', `${arch}-apple-macos12`, '-o', part, source('mac.swift')]);
    return part;
  });
  run('lipo', ['-create', '-output', out('listener'), ...parts]);
  for (const part of parts) rmSync(part);
  if (tests) run('swiftc', ['-O', '-o', out('click'), join(app, 'test/tools/click.swift')]);
} else if (process.platform === 'win32') {
  const net = join(process.env.WINDIR, 'Microsoft.NET', 'Framework64', 'v4.0.30319');
  run(join(net, 'csc.exe'), [
    '/nologo',
    '/optimize',
    '/target:winexe',
    '/platform:anycpu',
    `/lib:${join(net, 'WPF')}`,
    '/reference:UIAutomationClient.dll,UIAutomationTypes.dll,WindowsBase.dll',
    `/out:${out('listener.exe')}`,
    source('windows.cs'),
  ]);
  if (tests)
    run(join(net, 'csc.exe'), [
      '/nologo',
      `/out:${out('click.exe')}`,
      join(app, 'test', 'tools', 'click.cs'),
    ]);
} else {
  // X11_ROOT: where the headers are, if they aren't installed.
  const root = process.env.X11_ROOT;
  const more = root ? [`-I${root}/usr/include`] : [];
  // The libraries themselves are on every desktop; the names without a version often aren't.
  const libraries = existsSync('/usr/lib/x86_64-linux-gnu/libX11.so')
    ? ['-lX11', '-lXi']
    : ['-l:libX11.so.6', '-l:libXi.so.6'];
  run('cc', [
    '-O2',
    '-Wall',
    '-Wextra',
    ...more,
    '-o',
    out('listener'),
    source('linux.c'),
    ...libraries,
  ]);
}
