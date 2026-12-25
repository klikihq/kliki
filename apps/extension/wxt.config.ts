import { cpSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'wxt';
import { brand } from '../../packages/brand/src/brand';

const e2e = !!process.env['RECORDER_E2E'];
const icons = fileURLToPath(new URL('../../packages/brand/assets/extension', import.meta.url));
const publicDir = fileURLToPath(new URL('./.generated-public', import.meta.url));
// Icons come from the brand package, so a rename or new logo reaches the extension too.
mkdirSync(`${publicDir}/icons`, { recursive: true });
for (const size of [16, 32, 48, 128])
  cpSync(`${icons}/icon-${size}.png`, `${publicDir}/icons/${size}.png`);

/** Chrome refuses files with these characters: "isn't UTF-8 encoded". Written as \uXXXX they are fine. */
const plainCharacters = {
  name: 'plain-characters',
  enforce: 'post' as const,
  generateBundle(_: unknown, bundle: Record<string, { type: string; code?: string }>) {
    for (const file of Object.values(bundle))
      if (file.type === 'chunk' && file.code)
        file.code = file.code.replace(
          /[\ufdd0-\ufdef\ufeff\ufffe\uffff]/g,
          (c) => `\\u${c.charCodeAt(0).toString(16)}`,
        );
  },
};

export default defineConfig({
  vite: () => ({ plugins: [plainCharacters] }),
  srcDir: 'src',
  publicDir: '.generated-public',
  outDirTemplate: e2e ? 'e2e' : 'recorder',
  manifestVersion: 3,
  imports: false,
  manifest: {
    name: `${brand.name} Recorder`,
    description: 'Click through your product to record an interactive demo.',
    minimum_chrome_version: '116',
    icons: { 16: 'icons/16.png', 32: 'icons/32.png', 48: 'icons/48.png', 128: 'icons/128.png' },
    // Each permission is explained in docs/extension.md.
    permissions: ['activeTab', 'scripting', 'storage', 'identity'],
    optional_host_permissions: ['<all_urls>'],
    // Tests can't press Chrome's own permission buttons, so their build starts with access.
    ...(e2e ? { host_permissions: ['<all_urls>'] } : {}),
    commands: {
      capture: {
        suggested_key: { default: 'Alt+Shift+S' },
        description: 'Save the screen as a step without clicking',
      },
    },
  },
});
