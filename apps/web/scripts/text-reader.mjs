// Copies what reads text in pictures into `public`, so browsers get it from this server
// and no picture or request goes anywhere else.
import { cpSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const app = join(dirname(fileURLToPath(import.meta.url)), '..');
const target = join(app, 'public/text-reader');
const require = createRequire(join(app, 'package.json'));
const reader = dirname(require.resolve('tesseract.js/package.json'));
const core = dirname(
  createRequire(join(reader, 'package.json')).resolve('tesseract.js-core/package.json'),
);
const words = dirname(require.resolve('@tesseract.js-data/eng/package.json'));

mkdirSync(target, { recursive: true });
cpSync(join(reader, 'dist/worker.min.js'), join(target, 'worker.min.js'));
// The browser takes the fastest of the three that it can run.
for (const kind of ['', '-simd', '-relaxedsimd'])
  cpSync(
    join(core, `tesseract-core${kind}-lstm.wasm.js`),
    join(target, `tesseract-core${kind}-lstm.wasm.js`),
  );
cpSync(join(words, '4.0.0_best_int/eng.traineddata.gz'), join(target, 'eng.traineddata.gz'));
