import { preparePage, type FetchBytes } from '@kliki/page/prepare';
import { saveReady } from './store';
import type { StoredPage } from './types';

/** Fetched once per recording, however many steps show it. */
const fetched = new Map<string, ReturnType<FetchBytes>>();
export const forgetFetched = () => fetched.clear();

const fetchBytes: FetchBytes = (url) => {
  let found = fetched.get(url);
  if (!found) {
    // Like the page itself did, so pictures behind a sign-in arrive too.
    found = fetch(url, {
      credentials: 'include',
      cache: 'force-cache',
      signal: AbortSignal.timeout(10_000),
    }).then(
      async (r) => (r.ok ? new Uint8Array(await r.arrayBuffer()) : null),
      () => null,
    );
    fetched.set(url, found);
  }
  return found;
};

/** Fetches what a copied page shows and keeps it, ready to be sent. */
export async function makeReady(page: StoredPage): Promise<void> {
  const { json, files } = await preparePage(page.captured, new Map(page.frames), fetchBytes);
  const packed = new Blob([json]).stream().pipeThrough(new CompressionStream('gzip'));
  await saveReady(
    {
      id: page.id,
      recordingId: page.recordingId,
      body: await new Response(packed).blob(),
      hashes: [...files.keys()],
    },
    files,
  );
}
