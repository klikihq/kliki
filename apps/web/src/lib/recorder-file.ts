import 'server-only';
import { access } from 'node:fs/promises';
import { join } from 'node:path';

/** The packed extension: next to the built server, or the extension's own output in development. */
export async function recorderFile(): Promise<string | null> {
  const places = [
    join(/* turbopackIgnore: true */ process.cwd(), 'recorder.zip'),
    join(/* turbopackIgnore: true */ process.cwd(), '../extension/.output/recorder.zip'),
  ];
  for (const path of places) {
    try {
      await access(path);
      return path;
    } catch {
      // Try the next place.
    }
  }
  return null;
}
